package main

import (
	"bufio"
	"bytes"
	"compress/gzip"
	_ "embed"
	"net/netip"
	"sort"
	"strings"
	"sync"
)

// DB-IP Country Lite, December 2026, CC BY 4.0. See NOTICE.md.
//
//go:embed country.csv.gz
var countryData []byte

type region struct {
	end  [16]byte
	code [2]byte
}

var loadRegions = sync.OnceValue(func() [2][]region {
	var out [2][]region
	z, err := gzip.NewReader(bytes.NewReader(countryData))
	if err != nil {
		panic(err)
	}
	defer z.Close()
	sc := bufio.NewScanner(z)
	for sc.Scan() {
		parts := strings.Split(sc.Text(), ",")
		ip := netip.MustParseAddr(parts[1])
		i := 0
		if ip.Is6() {
			i = 1
		}
		out[i] = append(out[i], region{ip.As16(), [2]byte{parts[2][0], parts[2][1]}})
	}
	if sc.Err() != nil {
		panic(sc.Err())
	}
	return out
})

func country(ip netip.Addr) string {
	if !ip.IsValid() {
		return "Unknown"
	}
	if ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() {
		return "Private"
	}
	if !ip.IsGlobalUnicast() {
		return "Unknown"
	}
	i := 0
	if ip.Is6() {
		i = 1
	}
	rows := loadRegions()[i]
	addr := ip.As16()
	idx := sort.Search(len(rows), func(j int) bool { return bytes.Compare(rows[j].end[:], addr[:]) >= 0 })
	if idx == len(rows) || string(rows[idx].code[:]) == "ZZ" {
		return "Unknown"
	}
	return string(rows[idx].code[:])
}
