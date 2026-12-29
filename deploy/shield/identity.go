package main

import (
	"fmt"
	"net/http"
	"net/netip"
	"regexp"
	"strings"
)

type sourceRule struct {
	Network netip.Prefix
	Headers []string
}
type identity struct {
	Client netip.Addr
	Source string
	Chain  []string
	Reason string
}

var supported = []string{"X-Forwarded-For", "Forwarded", "CF-Connecting-IP", "True-Client-IP", "X-Real-IP", "X-Client-IP", "X-Azure-ClientIP", "Fastly-Client-IP"}
var customIP = regexp.MustCompile("(?i)^X-[a-z0-9][a-z0-9-]{0,40}-IP$")

func fields(name string) ([]string, error) {
	var out []string
	for _, h := range strings.Split(name, "+") {
		valid := customIP.MatchString(h)
		for _, known := range supported {
			if strings.EqualFold(known, h) {
				valid = true
				h = known
				break
			}
		}
		if !valid || len(out) >= 4 {
			return nil, fmt.Errorf("invalid client address header")
		}
		for _, existing := range out {
			if strings.EqualFold(existing, h) {
				return nil, fmt.Errorf("duplicate client address header")
			}
		}
		out = append(out, h)
	}
	return out, nil
}
func (c *config) profiles(raw string) error {
	for _, part := range strings.Fields(raw) {
		cidr, name, ok := strings.Cut(part, "=")
		prefix, err := netip.ParsePrefix(cidr)
		if !ok || err != nil || prefix.Bits() == 0 || prefix.Addr().Is4In6() || len(c.rules) >= 128 {
			return fmt.Errorf("invalid proxy profile")
		}
		allowed := false
		for _, p := range c.cdn {
			if p.Bits() <= prefix.Bits() && p.Contains(prefix.Addr()) {
				allowed = true
			}
		}
		if !allowed {
			return fmt.Errorf("profile outside trusted networks")
		}
		for _, rule := range c.rules {
			if rule.Network == prefix.Masked() {
				return fmt.Errorf("duplicate proxy profile")
			}
		}
		names, err := fields(name)
		if err != nil {
			return err
		}
		c.rules = append(c.rules, sourceRule{prefix.Masked(), names})
	}
	return nil
}
func (c config) trusted(ip netip.Addr) bool {
	for _, p := range c.cdn {
		if p.Contains(ip) {
			return true
		}
	}
	return false
}
func readAddress(s string) (netip.Addr, bool) {
	s = strings.TrimSpace(s)
	if strings.HasPrefix(s, "\"") && strings.HasSuffix(s, "\"") && len(s) >= 2 {
		s = s[1 : len(s)-1]
	}
	ip, err := netip.ParseAddr(s)
	if err != nil {
		if ep, e := netip.ParseAddrPort(s); e == nil {
			ip = ep.Addr()
		} else if strings.HasPrefix(s, "[") && strings.HasSuffix(s, "]") {
			ip, _ = netip.ParseAddr(s[1 : len(s)-1])
		}
	}
	ip = ip.Unmap()
	return ip, ip.IsValid() && ip.Zone() == "" && !ip.IsUnspecified() && !ip.IsMulticast() && !ip.IsLinkLocalUnicast() && ip.String() != "255.255.255.255"
}
func (c config) resolveField(r *http.Request, header string, peer netip.Addr) (identity, bool) {
	values := r.Header.Values(header)
	if len(values) != 1 || len(values[0]) > 2048 {
		return identity{}, false
	}
	// Do not split delimiters inside quoted Forwarded extensions.
	// Accept quoted IP endpoints only, without escaping or quoted delimiters.
	quoted := false
	for _, token := range values[0] {
		switch token {
		case '"':
			quoted = !quoted
		case ',', ';':
			if quoted {
				return identity{}, false
			}
		case 92:
			return identity{}, false
		}
	}
	if quoted {
		return identity{}, false
	}
	parts := strings.Split(values[0], ",")
	chain := header == "X-Forwarded-For" || header == "Forwarded"
	if len(parts) > 16 || len(parts) > 1 && (!chain || len(c.cdn) == 0) {
		return identity{}, false
	}
	out := identity{Source: header, Chain: []string{peer.String()}}
	for i := len(parts) - 1; i >= 0; i-- {
		field := parts[i]
		if header == "Forwarded" {
			field = ""
			for _, param := range strings.Split(parts[i], ";") {
				k, v, ok := strings.Cut(strings.TrimSpace(param), "=")
				if !ok || k == "" || v == "" {
					return identity{}, false
				}
				if strings.EqualFold(k, "for") {
					if field != "" {
						return identity{}, false
					}
					field = v
				} else if strings.ContainsAny(v, "\"\\") {
					return identity{}, false
				}
			}
		}
		ip, ok := readAddress(field)
		if !ok || (!peer.IsLoopback() && ip.IsLoopback()) {
			return identity{}, false
		}
		out.Chain = append(out.Chain, ip.String())
		if !chain || !c.trusted(ip) {
			out.Client = ip
			return out, true
		}
	}
	return identity{}, false
}
func (c config) resolve(r *http.Request) (identity, bool) {
	addr, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return identity{Reason: "Invalid TCP peer"}, false
	}
	peer := addr.Addr().Unmap()
	direct := identity{Client: peer, Source: "TCP", Chain: []string{peer.String()}}
	if peer.IsLoopback() && r.Method == "GET" && r.URL.Path == "/api/health" {
		return direct, true
	}
	if !strings.EqualFold(r.Host, c.origin.Host) && !(c.origin.Port() == "443" && strings.EqualFold(r.Host, c.origin.Hostname())) {
		return identity{Reason: "Unexpected host"}, false
	}
	if !c.proxy {
		return direct, true
	}
	if len(c.cdn) > 0 && !c.trusted(peer) {
		return identity{Reason: "Untrusted proxy"}, false
	}
	names := strings.Split(c.header, "+")
	best := -1
	for _, p := range c.rules {
		if p.Network.Contains(peer) && p.Network.Bits() > best {
			names = p.Headers
			best = p.Network.Bits()
		}
	}
	var chosen identity
	for i, name := range names {
		v, ok := c.resolveField(r, name, peer)
		if !ok {
			return identity{Reason: "Missing or ambiguous " + name}, false
		}
		if i == 0 {
			chosen = v
		} else if chosen.Client != v.Client {
			return identity{Reason: "Conflicting trusted headers"}, false
		}
	}
	chosen.Source = strings.Join(names, " + ")
	return chosen, chosen.Client.IsValid()
}
func (c config) client(r *http.Request) (netip.Addr, bool) {
	v, ok := c.resolve(r)
	return v.Client, ok
}
