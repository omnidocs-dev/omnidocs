package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestForwarding(t *testing.T) {
	u, _ := url.Parse("https://docs.example.org")
	c := config{origin: u, proxy: true, cdn: []netip.Prefix{netip.MustParsePrefix("192.0.2.0/24")}, header: "CF-Connecting-IP"}
	r := httptest.NewRequest("GET", u.String(), nil)
	r.RemoteAddr = "203.0.113.1:234"
	r.Header.Set(c.header, "198.51.100.87")
	if _, ok := c.client(r); ok {
		t.Fatal("untrusted peer")
	}
	r.RemoteAddr = "192.0.2.1:312"
	if ip, ok := c.client(r); !ok || ip.String() != "198.51.100.87" {
		t.Fatal("client")
	}
	r.Header.Add(c.header, "192.0.2.88")
	if _, ok := c.client(r); ok {
		t.Fatal("ambiguous chain")
	}
}
func TestGateway(t *testing.T) {
	window := &pauseWindow{}
	origin, _ := url.Parse("http://192.168.3.100:8417")
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Forwarded-For") != "192.0.2.1" {
			t.Errorf("client %q", r.Header.Get("X-Forwarded-For"))
		}
		expected := "enforce "
		if window.deadline(time.Now()) > 0 {
			expected = "monitor "
		}
		if !strings.HasPrefix(r.Header.Get("X-Omnishield-Runtime"), expected) {
			t.Error("missing gateway evidence")
		}
		io.Copy(w, r.Body)
	}))
	defer upstream.Close()
	u, _ := url.Parse(upstream.URL)
	g, e := gateway(config{origin: origin, mode: "enforce", pause: window}, u)
	if e != nil {
		t.Fatal(e)
	}
	for _, item := range []struct {
		method, path, body string
		status             int
	}{
		{"GET", "/api/health", "", 200}, {"HEAD", "/", "", 200}, {"DELETE", "/api/shares/abc", "", 200},
		{"POST", "/api/auth/login", `{"email":"user@example.com","password":"randomText!2"}`, 200},
		{"POST", "/api/spaces/abcd/edits", `{"text":"<script>code example</script>"}`, 200},
		{"POST", "/api/github/hooks/abc", `{ "raw": true }`, 200},
		{"PUT", "/api/health", "", 405},
	} {
		r := httptest.NewRequest(item.method, item.path, strings.NewReader(item.body))
		r.Host = origin.Host
		r.Header.Set("User-Agent", "OmniDocs test")
		r.Header.Set("Accept", "application/json")
		r.Header.Set("X-Forwarded-For", "198.51.100.8")
		r.Header.Set("X-Omnishield-Runtime", "spoof")
		if item.body != "" {
			r.Header.Set("Content-Type", "application/json")
		}
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		if w.Code != item.status || item.status == 200 && w.Body.String() != item.body {
			t.Errorf("%s %d body %q", item.path, w.Code, w.Body.String())
		}
	}

	// CRS should reject a media type outside the configured protocol policy.
	r := httptest.NewRequest("POST", "/api/auth/discover", strings.NewReader("sample"))
	r.Host = origin.Host
	r.Header.Set("Content-Type", "application/x-unknown-test")
	r.Header.Set("User-Agent", "OmniDocs test")
	r.Header.Set("Accept", "application/json")
	r.Header.Set("Content-Length", "6")
	w := httptest.NewRecorder()
	g.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Errorf("expected CRS rejection, got %d", w.Code)
	}

	for _, item := range []struct {
		offset time.Duration
		status int
	}{{time.Minute, 200}, {-time.Second, 403}, {time.Minute, 200}, {0, 403}} {
		window.until.Store(time.Now().Add(item.offset).UnixMilli())
		req := httptest.NewRequest("POST", "/api/auth/discover", strings.NewReader("sample"))
		req.Host = origin.Host
		req.Header.Set("Content-Type", "application/x-unknown-test")
		req.Header.Set("User-Agent", "OmniDocs test")
		req.Header.Set("Accept", "application/json")
		req.Header.Set("Content-Length", "6")
		out := httptest.NewRecorder()
		g.ServeHTTP(out, req)
		if out.Code != item.status {
			t.Errorf("window %v: got %d", item.offset, out.Code)
		}
	}
}
