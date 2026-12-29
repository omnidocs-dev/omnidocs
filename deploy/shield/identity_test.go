package main

import (
	"net/http/httptest"
	"net/netip"
	"net/url"
	"testing"
)

func TestTrustedChain(t *testing.T) {
	u, _ := url.Parse("https://docs.example.org")
	c := config{origin: u, proxy: true, cdn: []netip.Prefix{netip.MustParsePrefix("192.0.2.0/24"), netip.MustParsePrefix("2001:db8:1::/48")}, header: "X-Forwarded-For"}
	r := httptest.NewRequest("GET", u.String(), nil)
	r.RemoteAddr = "192.0.2.3:1234"
	r.Header.Set(c.header, "198.51.100.1, 203.0.113.8, 2001:db8:1::2")
	if v, ok := c.resolve(r); !ok || v.Client.String() != "203.0.113.8" || len(v.Chain) != 3 {
		t.Fatal(v)
	}
	if c.profiles("198.51.100.0/24=X-Real-IP") == nil {
		t.Fatal("trust expansion")
	}
	if err := c.profiles("192.0.2.0/25=Forwarded+X-Edge-IP"); err != nil {
		t.Fatal(err)
	}
	r.Header.Set("Forwarded", `for="[2001:db8::8]:443";proto=https, for=192.0.2.2`)
	r.Header.Set("X-Edge-IP", "2001:db8::8")
	if v, ok := c.resolve(r); !ok || v.Client.String() != "2001:db8::8" {
		t.Fatal(v)
	}
	r.Header.Set("X-Edge-IP", "203.0.113.77")
	if _, ok := c.resolve(r); ok {
		t.Fatal("conflict")
	}
	r.Header.Del("X-Edge-IP")
	if _, ok := c.resolve(r); ok {
		t.Fatal("missing header")
	}
	r.RemoteAddr = "203.0.113.8:8080"
	if _, ok := c.resolve(r); ok {
		t.Fatal("untrusted")
	}
	c.proxy = false
	if v, ok := c.resolve(r); !ok || v.Source != "TCP" || v.Client.String() != "203.0.113.8" {
		t.Fatal(v)
	}
}

func TestAmbiguousChains(t *testing.T) {
	u, _ := url.Parse("https://docs.example.org")
	c := config{origin: u, proxy: true, cdn: []netip.Prefix{netip.MustParsePrefix("192.0.2.0/24")}, header: "Forwarded"}
	r := httptest.NewRequest("GET", u.String(), nil)
	r.RemoteAddr = "192.0.2.1:443"
	for _, value := range []string{`for="203.0.113.1,for=198.51.100.1`, `for=;for=203.0.113.1`, `for=192.0.2.3`, `for=unknown`, `for=203.0.113.1;for=203.0.113.2`} {
		r.Header.Set(c.header, value)
		if _, ok := c.resolve(r); ok {
			t.Fatal(value)
		}
	}
	r.Header.Set(c.header, "for=203.0.113.1")
	r.Header.Add(c.header, "for=198.51.100.1")
	if _, ok := c.resolve(r); ok {
		t.Fatal("duplicate header")
	}
}
