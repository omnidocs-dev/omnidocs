// OmniShield is the sole HTTP listener in the hosted image. Only the local
// Express process receives normalized requests. TLS stays with Caddy or the CDN.
package main

import (
	"bufio"
	"context"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/netip"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	crs "github.com/corazawaf/coraza-coreruleset/v4"
	"github.com/corazawaf/coraza/v3"
	"github.com/corazawaf/coraza/v3/experimental"
	wafhttp "github.com/corazawaf/coraza/v3/http"
)

type pauseWindow struct{ until atomic.Int64 }

func (p *pauseWindow) deadline(now time.Time) int64 {
	if p == nil {
		return 0
	}
	until := p.until.Load()
	if until <= now.UnixMilli() {
		return 0
	}
	return until
}

// Only the parent process can write to this pipe. No network control listener.
func (p *pauseWindow) control(b *bans) {
	scanner := bufio.NewScanner(os.Stdin)
	for scanner.Scan() {
		parts := strings.Fields(scanner.Text())
		if len(parts) == 4 && parts[1] == "release" {
			id, e := strconv.ParseUint(parts[0], 10, 64)
			addr, e2 := netip.ParseAddr(parts[2])
			until, e3 := strconv.ParseInt(parts[3], 10, 64)
			if e == nil && e2 == nil && e3 == nil {
				result := 0
				if b.release(addr, until) {
					result = 1
				}
				fmt.Printf("window %d %d\n", id, result)
			}
			continue
		}
		if len(parts) != 2 {
			continue
		}
		id, err := strconv.ParseUint(parts[0], 10, 64)
		minutes, e := strconv.Atoi(parts[1])
		if err != nil || e != nil || (minutes != 0 && minutes != 1 && minutes != 5 && minutes != 15) {
			continue
		}
		var until int64
		if minutes > 0 {
			until = time.Now().Add(time.Duration(minutes) * time.Minute).UnixMilli()
		}
		p.until.Store(until)
		fmt.Printf("window %d %d\n", id, until)
	}
	p.until.Store(0)
}

type config struct {
	rules   []sourceRule
	blocks  *bans
	catalog *catalog
	pause   *pauseWindow
	origin  *url.URL
	cdn     []netip.Prefix
	header  string
	mode    string
	proxy   bool
}

func readConfig() (config, error) {
	var c config
	u, err := url.Parse(os.Getenv("OMNIDOCS_PUBLIC_URL"))
	if err != nil || u.Host == "" || u.User != nil || u.Path != "" && u.Path != "/" || u.Scheme != "http" && u.Scheme != "https" {
		return c, fmt.Errorf("invalid public origin")
	}
	c.origin = u
	c.proxy = os.Getenv("OMNIDOCS_BEHIND_PROXY") == "1"
	c.mode = os.Getenv("OMNISHIELD_MODE")
	switch c.mode {
	case "learning", "monitor", "enforce", "strict":
	default:
		return c, fmt.Errorf("invalid shield mode")
	}
	c.header = "X-Forwarded-For"
	if raw, ok := os.LookupEnv("OMNIDOCS_WAF_NETWORKS"); ok {
		if !c.proxy || u.Scheme != "https" || len(strings.Fields(raw)) == 0 {
			return c, fmt.Errorf("CDN requires HTTPS public origin and trusted networks")
		}
		for _, value := range strings.Fields(raw) {
			p, err := netip.ParsePrefix(value)
			if err != nil {
				ip, e := netip.ParseAddr(value)
				if e != nil {
					return c, fmt.Errorf("invalid CDN address")
				}
				p = netip.PrefixFrom(ip, ip.BitLen())
			}
			if p.Bits() == 0 {
				return c, fmt.Errorf("refusing universal CDN network")
			}
			c.cdn = append(c.cdn, p)
		}
		if raw := os.Getenv("OMNISHIELD_CDN_HEADER"); raw != "" {
			names, e := fields(raw)
			if e != nil {
				return c, e
			}
			c.header = strings.Join(names, "+")
		}
		if err := c.profiles(os.Getenv("OMNISHIELD_PROXY_PROFILES")); err != nil {
			return c, err
		}
	}
	return c, nil
}

func engine(c config) (coraza.WAF, error) {
	mode := "On"
	if c.mode == "monitor" || c.mode == "learning" {
		mode = "DetectionOnly"
	}
	// Rich documents legitimately contain executable examples, SQL and XML.
	// Inspect their headers and URL here, then apply the application schemas.
	directives := `
SecRuleEngine ` + mode + `
SecAuditEngine Off
SecRequestBodyAccess On
SecResponseBodyAccess Off
SecRequestBodyInMemoryLimit 2097152
SecRequestBodyLimit 10486784
SecRequestBodyLimitAction Reject
SecRequestBodyJsonDepthLimit 128
SecRule REQUEST_HEADERS:Content-Type "^application/json" "id:11001,phase:1,t:lowercase,pass,nolog,ctl:requestBodyProcessor=JSON"
SecRule REQUEST_URI "@rx (?i)^/api/(?:spaces/(?:import|[^/?]+/(?:edits|pages|engineering|history|assistant|code-index))|(?:github|gitlab|engineering)/hooks|wiki-assistant)(?:/|[?]|$)" "id:11002,phase:1,pass,nolog,ctl:requestBodyAccess=Off"
SecAction "id:11003,phase:1,pass,nolog,setvar:'tx.allowed_methods=GET HEAD POST DELETE'"
SecAction "id:11004,phase:1,pass,nolog,setvar:'tx.blocking_paranoia_level=1',setvar:'tx.detection_paranoia_level=2',setvar:'tx.inbound_anomaly_score_threshold=5'"
Include @crs-setup.conf.example
Include @owasp_crs/REQUEST-*.conf
SecRuleRemoveById 920350
`
	cfg := coraza.NewWAFConfig().WithRootFS(crs.FS).WithDirectives(directives)
	if c.catalog != nil {
		cfg = experimental.WAFConfigWithRuleObserver(cfg, c.catalog.collect)
	}
	return coraza.NewWAF(cfg)
}

func gateway(c config, upstream *url.URL) (http.Handler, error) {
	if c.blocks == nil {
		c.blocks, _ = openBans("")
	}
	waf, err := engine(c)
	if err != nil {
		return nil, err
	}
	if c.catalog != nil {
		c.catalog.publish(waf.(experimental.WAFWithRules))
	}
	var detector coraza.WAF
	if c.mode == "enforce" || c.mode == "strict" {
		detection := c
		detection.catalog = nil
		detection.mode = "monitor"
		detector, err = engine(detection)
		if err != nil {
			return nil, err
		}
	}
	type windowKey struct{}
	// Only requests that passed the live Coraza handler reach Rewrite.
	var inspected, refused atomic.Uint64
	proxy := &httputil.ReverseProxy{Rewrite: func(p *httputil.ProxyRequest) {
		p.SetURL(upstream)
		p.Out.Host = p.In.Host
		if !c.proxy || len(c.cdn) > 0 {
			p.Out.Header.Del("X-OmniDocs-Caddy")
		}
		until, _ := p.In.Context().Value(windowKey{}).(int64)
		mode := c.mode
		if until > 0 {
			mode = "monitor"
		}
		p.Out.Header.Set("X-Omnishield-Runtime", fmt.Sprintf("%s %d %d %d", mode, inspected.Load(), refused.Load(), until))
		p.Out.Header.Set("X-Forwarded-For", p.In.Header.Get("X-Forwarded-For"))
		p.Out.Header.Set("X-Forwarded-Proto", c.origin.Scheme)
	}, ErrorHandler: func(w http.ResponseWriter, _ *http.Request, _ error) { reject(w, 502) }}
	type forwardedKey struct{}
	forward := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		*r.Context().Value(forwardedKey{}).(*bool) = true
		proxy.ServeHTTP(w, r)
	})
	guarded := wafhttp.WrapHandler(tracedEngine{waf}, forward)
	var observe http.Handler
	if detector != nil {
		observe = wafhttp.WrapHandler(tracedEngine{detector}, forward)
	}
	slots := make(chan struct{}, 64)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-OmniShield", "active")
		if c.origin.Scheme == "https" {
			w.Header().Set("Strict-Transport-Security", "max-age=31536000")
		}
		r.Header.Del("X-Omnishield-Runtime")
		var e *incident
		deny := func(status int) {
			refused.Add(1)
			if e != nil {
				e.Decision = "blocked"
				if e.Reason == "" {
					e.Reason = "Gateway · " + http.StatusText(status)
				}
			}
			reject(w, status)
		}
		identity, ok := c.resolve(r)
		ip := identity.Client
		if !ok {
			if peer, err := netip.ParseAddrPort(r.RemoteAddr); err == nil {
				ip = peer.Addr().Unmap()
				e, _ = startTrace(w, r, ip, c.mode)
				e.Reason = identity.Reason
				e.Source = "Rejected TCP peer"
				defer e.finish(ip, nil, 403)
			}
			deny(403)
			return
		}
		writer := &statusWriter{ResponseWriter: w}
		w = writer
		var buf *sample
		e, buf = startTrace(w, r, ip, c.mode)
		e.Source = identity.Source
		e.Chain = identity.Chain
		r.Header.Set("X-Omnishield-Source", e.Source)
		r.Header.Set("X-Omnishield-Chain", strings.Join(e.Chain, ","))
		for _, name := range supported {
			r.Header.Del(name)
		}
		for _, name := range strings.Split(c.header, "+") {
			r.Header.Del(name)
		}
		for _, rule := range c.rules {
			for _, name := range rule.Headers {
				r.Header.Del(name)
			}
		}
		r.Header.Set("X-Omnishield-Country", country(ip))
		r.Header.Set("X-Omnishield-Peer", e.Peer)
		defer func() { e.finish(ip, buf, writer.code) }()
		if item, blocked := c.blocks.lookup(ip, time.Now()); blocked {
			w.Header().Set("Retry-After", strconv.FormatInt(1+(item.Until-time.Now().UnixMilli())/1000, 10))
			e.Reason = "OD-104 · Active IP block"
			deny(429)
			return
		}
		if reason := restrictedPath(r.URL.Path); reason != "" {
			e.Reason = reason
			c.blocks.mark(ip, reason, true, time.Now())
			deny(403)
			return
		}
		if r.URL.Path == "/.well-known/omnishield-check" {
			e.Reason = "OD-100 · Diagnostic check"
			w.Header().Set("X-OmniShield-Rule", "OD-100")
			deny(403)
			return
		}
		switch r.Method {
		case "GET", "HEAD", "POST", "DELETE":
		default:
			deny(405)
			return
		}
		if r.URL.IsAbs() || strings.HasPrefix(r.URL.Path, "//") || r.Header.Get("Upgrade") != "" {
			deny(400)
			return
		}
		for _, h := range []string{"Forwarded", "CF-Connecting-IP", "X-Real-IP", "True-Client-IP", "X-Forwarded-Host", "X-Forwarded-Proto", "X-Forwarded-For"} {
			r.Header.Del(h)
		}
		r.Header.Set("X-Forwarded-For", ip.String())
		r.RemoteAddr = net.JoinHostPort(ip.String(), "0")
		max := int64(2 << 20)
		if strings.EqualFold(strings.TrimSuffix(r.URL.Path, "/"), "/api/spaces/import") {
			max = (10 << 20) + 1024
		}
		if r.ContentLength > max {
			deny(413)
			return
		}
		if r.Body != nil {
			r.Body = http.MaxBytesReader(w, r.Body, max)
		}
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		default:
			deny(503)
			return
		}
		inspected.Add(1)
		forwarded := false
		handler := guarded
		ctx := context.WithValue(context.WithValue(r.Context(), traceKey{}, e), forwardedKey{}, &forwarded)
		if until := c.pause.deadline(time.Now()); until > 0 && observe != nil {
			handler = observe
			e.Mode = "monitor"
			ctx = context.WithValue(ctx, windowKey{}, until)
			w.Header().Set("X-OmniShield", "monitor")
		}
		handler.ServeHTTP(w, r.WithContext(ctx))
		if !forwarded {
			e.Decision = "blocked"
			if len(e.Rules) == 0 {
				e.Reason = "Request processing failed"
			} else if writer.code == 403 && e.Mode != "monitor" && e.Mode != "learning" {
				c.blocks.mark(ip, fmt.Sprintf("CRS %d · 3 rejections", e.Rules[0].ID), false, time.Now())
			}
			refused.Add(1)
		}
	}), nil
}

func reject(w http.ResponseWriter, status int) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	fmt.Fprint(w, `{"error":"Request refused by OmniShield."}`)
}

func main() {
	c, err := readConfig()
	if err != nil {
		log.Fatal(err)
	}
	u, _ := url.Parse("http://127.0.0.1:4175")
	if raw := os.Getenv("OMNISHIELD_BLOCK_MINUTES"); raw != "" {
		minutes, err := strconv.Atoi(raw)
		if err != nil || minutes < 1 || minutes > 1440 {
			log.Fatal("invalid OMNISHIELD_BLOCK_MINUTES")
		}
		blockTime = time.Duration(minutes) * time.Minute
	}
	c.catalog = &catalog{}
	c.pause = &pauseWindow{}
	root := os.Getenv("OMNIDOCS_SERVICE_DATA")
	if root == "" {
		root = "/data"
	}
	c.blocks, err = openBans(filepath.Join(root, ".omnishield-blocks.json"))
	if err != nil {
		log.Fatal(err)
	}
	go c.blocks.run()
	go c.pause.control(c.blocks)
	policy := "TCP"
	if c.proxy {
		policy = "Caddy"
	}
	if len(c.cdn) > 0 {
		policy = "Trusted proxy"
	}
	emit("identity", map[string]any{"mode": policy, "header": c.header, "networks": c.cdn, "profiles": c.rules})
	handler, err := gateway(c, u)
	if err != nil {
		log.Fatal(err)
	}
	srv := &http.Server{Addr: ":4174", Handler: handler, ReadHeaderTimeout: 8 * time.Second, ReadTimeout: 60 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32768}
	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer cancel()
	go func() {
		<-ctx.Done()
		shutdown, done := context.WithTimeout(context.Background(), 5*time.Second)
		defer done()
		srv.Shutdown(shutdown)
	}()
	if err = srv.ListenAndServe(); err != http.ErrServerClosed {
		log.Fatal(err)
	}
}
