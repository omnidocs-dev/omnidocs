package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestSecretFiles(t *testing.T) {
	for _, p := range []string{"/.git/config", "/dir/.ENV.local", "/.svn/", "/.ssh/id_rsa", "/backup.sql", "/a/.env", "/a/%2egit/config"} {
		if restrictedPath(p) == "" {
			t.Error(p)
		}
	}
	for _, p := range []string{"/api/git", "/docs/git", "/api/spaces/name/edits", "/assets/env.js", "/.well-known/acme-challenge/x"} {
		if restrictedPath(p) != "" {
			t.Error(p)
		}
	}
}
func TestBanStore(t *testing.T) {
	file := filepath.Join(t.TempDir(), "list")
	b, _ := openBans(file)
	ip := netip.MustParseAddr("10.0.0.7")
	now := time.Now()
	for i := 0; i < 3; i++ {
		b.mark(ip, "test", false, now)
		if _, ok := b.lookup(ip, now); ok != (i == 2) {
			t.Fatal(i)
		}
	}
	if err := b.persist(); err != nil {
		t.Fatal(err)
	}
	b, err := openBans(file)
	if err != nil {
		t.Fatal(err)
	}
	item, ok := b.lookup(ip, now)
	if !ok || b.release(ip, item.Until+1) || !b.release(ip, item.Until) {
		t.Fatal("release")
	}
	if _, ok := b.lookup(ip, now); ok {
		t.Fatal("still blocked")
	}
	b.mark(ip, "test", true, now)
	if _, ok := b.lookup(ip, now.Add(blockTime)); ok {
		t.Fatal("expiry")
	}
	if country(ip) != "Private" || country(netip.MustParseAddr("1.0.0.1")) != "AU" {
		t.Fatal("country")
	}
}
func TestTrace(t *testing.T) {
	var buf sample
	buf.Write([]byte(`{"password":"DO_NOT_KEEP","unknown":"DO_NOT_KEEP","data":[{"name":"DO_NOT_KEEP"}]}`))
	if strings.Contains(buf.preview(), "DO_NOT_KEEP") || !strings.Contains(buf.preview(), "redacted") {
		t.Fatal("body")
	}
	if strings.Contains(cleanPath("/api/share/privateLink/workspace"), "privateLink") {
		t.Fatal("path")
	}
	req := httptest.NewRequest("POST", "/api/auth/login?q=DO_NOT_KEEP", strings.NewReader("DO_NOT_KEEP"))
	req.Header.Set("Authorization", "DO_NOT_KEEP")
	req.Header.Set("Content-Type", "application/json")
	e, s := startTrace(httptest.NewRecorder(), req, netip.MustParseAddr("192.0.2.1"), "enforce")
	b, _ := json.Marshal(e)
	if s != nil || strings.Contains(string(b), "DO_NOT_KEEP") {
		t.Fatal("privacy")
	}
}
func TestLocalProtection(t *testing.T) {
	u, _ := url.Parse("https://docs.example.org")
	b, _ := openBans("")
	stub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(200) }))
	defer stub.Close()
	target, _ := url.Parse(stub.URL)
	g, err := gateway(config{blocks: b, origin: u, mode: "enforce"}, target)
	if err != nil {
		t.Fatal(err)
	}
	try := func(p string, status int) {
		r := httptest.NewRequest("GET", p, nil)
		r.Host = u.Host
		r.RemoteAddr = "10.0.0.2:3417"
		r.Header.Set("User-Agent", "OmniDocs test")
		r.Header.Set("Accept", "application/json")
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		if w.Code != status {
			t.Errorf("%s %d", p, w.Code)
		}
	}
	try("/.well-known/omnishield-check", 403)
	try("/api/mode", 200)
	try("/.git/config", 403)
	try("/api/mode", 429)
	ip := netip.MustParseAddr("10.0.0.2")
	v, _ := b.lookup(ip, time.Now())
	if !b.release(ip, v.Until) {
		t.Fatal("release")
	}
	try("/api/mode", 200)
}
