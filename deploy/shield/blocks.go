package main

import (
	"encoding/json"
	"net/netip"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"
)

var blockTime = 15 * time.Minute

type restriction struct {
	IP, Country, Reason string
	Since, Until        int64
}
type strikes struct {
	start time.Time
	hits  int
}
type bans struct {
	sync.Mutex
	file    string
	entries map[netip.Addr]restriction
	scores  map[netip.Addr]strikes
	dirty   chan struct{}
}

func openBans(file string) (*bans, error) {
	b := &bans{file: file, entries: map[netip.Addr]restriction{}, scores: map[netip.Addr]strikes{}, dirty: make(chan struct{}, 1)}
	if file == "" {
		return b, nil
	}
	raw, err := os.ReadFile(file)
	if err == nil {
		if err = json.Unmarshal(raw, &b.entries); err != nil || b.entries == nil {
			return nil, os.ErrInvalid
		}
	} else if !os.IsNotExist(err) {
		return nil, err
	}
	for ip, item := range b.entries {
		if item.Until > time.Now().UnixMilli() {
			emit("ban", item)
		} else {
			delete(b.entries, ip)
		}
	}
	return b, nil
}
func (b *bans) persist() error {
	if b.file == "" {
		return nil
	}
	b.Lock()
	for ip, item := range b.entries {
		if item.Until <= time.Now().UnixMilli() {
			delete(b.entries, ip)
		}
	}
	data, err := json.Marshal(b.entries)
	b.Unlock()
	if err != nil {
		return err
	}
	if err = os.WriteFile(b.file+".tmp", data, 0600); err != nil {
		return err
	}
	return os.Rename(b.file+".tmp", b.file)
}
func (b *bans) run() {
	for range b.dirty {
		time.Sleep(100 * time.Millisecond)
		if b.persist() != nil {
			emit("storage", false)
			time.Sleep(time.Second)
			b.changed()
		} else {
			emit("storage", true)
		}
	}
}
func (b *bans) changed() {
	select {
	case b.dirty <- struct{}{}:
	default:
	}
}
func (b *bans) lookup(ip netip.Addr, now time.Time) (restriction, bool) {
	b.Lock()
	defer b.Unlock()
	v, ok := b.entries[ip]
	if ok && v.Until <= now.UnixMilli() {
		delete(b.entries, ip)
		b.changed()
		return restriction{}, false
	}
	return v, ok
}
func (b *bans) mark(ip netip.Addr, reason string, immediate bool, now time.Time) {
	if !ip.IsValid() || ip.IsLoopback() {
		return
	}
	b.Lock()
	defer b.Unlock()
	if b.entries[ip].Until > now.UnixMilli() {
		return
	}
	if !immediate {
		s := b.scores[ip]
		if now.Sub(s.start) >= time.Minute {
			s = strikes{start: now}
		}
		s.hits++
		if s.hits < 3 {
			if len(b.scores) >= 8192 {
				for addr, v := range b.scores {
					if now.Sub(v.start) >= time.Minute {
						delete(b.scores, addr)
					}
				}
			}
			if len(b.scores) < 8192 {
				b.scores[ip] = s
			}
			return
		}
	}
	delete(b.scores, ip)
	if len(b.entries) >= 4096 {
		for addr, v := range b.entries {
			if v.Until <= now.UnixMilli() {
				delete(b.entries, addr)
			}
		}
		if len(b.entries) >= 4096 {
			return
		}
	}
	v := restriction{ip.String(), country(ip), reason, now.UnixMilli(), now.Add(blockTime).UnixMilli()}
	b.entries[ip] = v
	emit("ban", v)
	b.changed()
}
func (b *bans) release(ip netip.Addr, until int64) bool {
	b.Lock()
	defer b.Unlock()
	if v, ok := b.entries[ip]; !ok || v.Until != until || until <= time.Now().UnixMilli() {
		return false
	}
	delete(b.entries, ip)
	delete(b.scores, ip)
	emit("released", ip.String())
	b.changed()
	return true
}
func restrictedPath(raw string) string {
	for i := 0; i < 4; i++ {
		clean := strings.ToLower(strings.ReplaceAll(raw, "\\", "/"))
		for _, part := range strings.Split(clean, "/") {
			part = strings.TrimRight(strings.SplitN(part, ";", 2)[0], " .")
			switch part {
			case ".git", ".svn", ".hg", ".bzr", ".gitconfig", ".git-credentials":
				return "OD-101 · Repository metadata"
			case ".env", ".envrc", ".npmrc", ".netrc", ".pypirc", ".aws", ".ssh", ".docker", ".kube", "id_rsa", "id_ed25519", "wp-config.php", "web.config", "phpinfo.php", ".htpasswd":
				return "OD-102 · Private configuration"
			case "backup.sql", "dump.sql", "database.sqlite", ".ds_store", "docker-compose.yml", "docker-compose.yaml":
				return "OD-103 · Backup or deployment file"
			}
			if strings.HasPrefix(part, ".env.") || strings.HasPrefix(part, ".env~") || strings.HasPrefix(part, ".env-") {
				return "OD-102 · Private configuration"
			}
		}
		if !strings.Contains(raw, "%") {
			break
		}
		next, err := url.PathUnescape(raw)
		if err != nil || next == raw {
			break
		}
		raw = next
	}
	return ""
}
