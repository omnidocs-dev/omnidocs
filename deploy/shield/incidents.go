package main

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/netip"
	"path"
	"regexp"
	"strings"
	"time"

	"github.com/corazawaf/coraza/v3"
	"github.com/corazawaf/coraza/v3/experimental"
	"github.com/corazawaf/coraza/v3/types"
)

type ruleHit struct {
	ID, Phase                      int
	Severity, Group, Target, Title string
}
type incident struct {
	Source                                                                                string
	Chain                                                                                 []string
	ID, IP, Peer, Country, Method, Path, Agent, ContentType, Body, Mode, Reason, Decision string
	Time, Bytes, Duration                                                                 int64
	Status, QueryFields                                                                   int
	Rules                                                                                 []ruleHit
}
type traceKey struct{}
type tracedEngine struct{ coraza.WAF }
type tracedTx struct {
	types.Transaction
	event *incident
}

func (w tracedEngine) NewTransactionWithOptions(opts experimental.Options) types.Transaction {
	tx := w.WAF.(experimental.WAFWithOptions).NewTransactionWithOptions(opts)
	e, _ := opts.Context.Value(traceKey{}).(*incident)
	return tracedTx{tx, e}
}

var messagePattern = regexp.MustCompile(`msg:'([^']{1,240})'`)

func ruleTitle(raw string) string {
	parts := messagePattern.FindStringSubmatch(raw)
	if len(parts) < 2 {
		return ""
	}
	return strings.TrimSpace(strings.Split(strings.Split(parts[1], "%{")[0], " (Total Score")[0])
}
func (t tracedTx) Close() error {
	if t.event != nil {
		for _, m := range t.MatchedRules() {
			if len(t.event.Rules) >= 16 {
				break
			}
			r := m.Rule()
			if r.ID() < 911000 || (r.Severity() == types.RuleSeverityUnset && r.ID() != 949110 && r.ID() != 949111) {
				continue
			}
			var field string
			if matches := m.MatchedDatas(); len(matches) > 0 {
				field = matches[0].Variable().Name()
			}
			t.event.Rules = append(t.event.Rules, ruleHit{r.ID(), int(r.Phase()), r.Severity().String(), path.Base(r.File()), field, ruleTitle(r.Raw())})
		}
	}
	return t.Transaction.Close()
}

type statusWriter struct {
	http.ResponseWriter
	code int
}

func (w *statusWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }
func (w *statusWriter) WriteHeader(code int) {
	if code >= 200 && w.code == 0 {
		w.code = code
	}
	w.ResponseWriter.WriteHeader(code)
}
func (w *statusWriter) Write(p []byte) (int, error) {
	if w.code == 0 {
		w.code = 200
	}
	return w.ResponseWriter.Write(p)
}
func (w *statusWriter) Flush() { _ = http.NewResponseController(w.ResponseWriter).Flush() }
func clip(s string, max int) string {
	if len(s) > max {
		s = s[:max] + "…"
	}
	return strings.Map(func(r rune) rune {
		if r < 32 || r == 127 {
			return -1
		}
		return r
	}, s)
}

var hideTail = regexp.MustCompile("(?i)(/(?:share|shares|hooks|invites|invitations|reset|verify|activate|callback|tokens?|credentials|secrets?)/).*")
var opaque = regexp.MustCompile("[A-Za-z0-9_=-]{24,}")

func cleanPath(s string) string {
	return clip(opaque.ReplaceAllString(hideTail.ReplaceAllString(s, "${1}[redacted]"), "[id]"), 300)
}

type copyBody struct {
	io.Reader
	io.Closer
}
type sample struct{ bytes.Buffer }

func (s *sample) Write(p []byte) (int, error) {
	n := len(p)
	if room := 4096 - s.Len(); room > 0 {
		s.Buffer.Write(p[:min(room, n)])
	}
	return n, nil
}

// Keep a bounded JSON outline, never arbitrary values, form data, or credentials.
func (s *sample) preview() string {
	if s == nil || s.Len() == 0 {
		return "Not captured"
	}
	var value any
	if json.Unmarshal(s.Bytes(), &value) != nil {
		return "Omitted (invalid or partial JSON)"
	}
	b, _ := json.MarshalIndent(outline(value, 0), "", "  ")
	return clip(string(b), 1500)
}
func outline(v any, depth int) any {
	if depth >= 4 {
		return "[nested]"
	}
	switch t := v.(type) {
	case map[string]any:
		out := map[string]any{}
		for k, item := range t {
			switch k {
			case "name", "title", "body", "query", "content", "description", "id", "type", "action", "data", "files", "items", "limit", "offset", "commands", "page", "mode", "status", "metadata", "message", "size", "text", "path", "version", "test", "resource", "email", "password", "token", "secret", "key":
				out[k] = outline(item, depth+1)
			default:
				out["[other fields]"] = "[redacted]"
			}
		}
		return out
	case []any:
		if len(t) == 0 {
			return []any{}
		}
		return []any{outline(t[0], depth+1), fmt.Sprintf("%d items", len(t))}
	case string:
		return "[redacted]"
	case float64:
		return "[number]"
	case bool:
		return "[boolean]"
	default:
		return nil
	}
}
func startTrace(w http.ResponseWriter, r *http.Request, ip netip.Addr, mode string) (*incident, *sample) {
	id := make([]byte, 12)
	rand.Read(id)
	peer, _ := netip.ParseAddrPort(r.RemoteAddr)
	e := &incident{ID: hex.EncodeToString(id), IP: ip.String(), Peer: peer.Addr().Unmap().String(), Time: time.Now().UnixMilli(), Method: clip(r.Method, 16), Path: cleanPath(r.URL.Path), Mode: mode, Bytes: r.ContentLength, QueryFields: len(r.URL.Query()), ContentType: clip(strings.SplitN(r.Header.Get("Content-Type"), ";", 2)[0], 80), Agent: clip(opaque.ReplaceAllString(r.UserAgent(), "[id]"), 180)}
	w.Header().Set("X-Request-ID", e.ID)
	r.Header.Set("X-Request-ID", e.ID)
	var buf *sample
	p := strings.ToLower(r.URL.Path)
	if r.Body != nil && r.ContentLength > 0 && r.ContentLength <= 4096 && strings.EqualFold(e.ContentType, "application/json") && !strings.HasPrefix(p, "/admin") && !strings.Contains(p, "/auth/") && !strings.Contains(p, "/hooks/") {
		buf = &sample{}
		r.Body = copyBody{io.TeeReader(r.Body, buf), r.Body}
	}
	return e, buf
}
func (e *incident) finish(ip netip.Addr, buf *sample, status int) {
	if e.Reason == "" && len(e.Rules) == 0 {
		return
	}
	if e.Reason == "" {
		e.Reason = fmt.Sprintf("CRS %d", e.Rules[0].ID)
	}
	if e.Decision == "" {
		e.Decision = "observed"
	}
	e.Status = status
	e.Duration = time.Now().UnixMilli() - e.Time
	e.Country = country(ip)
	e.Body = buf.preview()
	emit("incident", e)
}
