package main

import (
	"encoding/json"
	"fmt"
	"github.com/corazawaf/coraza/v3/experimental"
	"github.com/corazawaf/coraza/v3/types"
	"path"
	"runtime/debug"
	"strings"
)

type catalog struct {
	Coraza       string
	CRS          string
	BlockMinutes int
	Loaded       int
	Groups       map[string][]int
	Levels       map[string]int
}

func (d *catalog) collect(m types.RuleMetadata) {
	if m.ID() == 920350 || m.ID() == 0 {
		return
	}
	name := strings.TrimSuffix(path.Base(m.File()), ".conf")
	if m.ID() >= 11001 && m.ID() <= 11004 {
		name = "OmniDocs"
	}
	if d.Groups == nil {
		d.Groups = map[string][]int{}
		d.Levels = map[string]int{}
	}
	d.Groups[name] = append(d.Groups[name], m.ID())
	for _, tag := range m.Tags() {
		if strings.HasPrefix(tag, "paranoia-level/") {
			d.Levels[tag]++
		}
	}
}
func (d *catalog) publish(w experimental.WAFWithRules) {
	d.BlockMinutes = int(blockTime.Minutes())
	d.Loaded = w.RulesCount()
	if info, ok := debug.ReadBuildInfo(); ok {
		for _, v := range info.Deps {
			switch v.Path {
			case "github.com/corazawaf/coraza/v3":
				d.Coraza = v.Version
			case "github.com/corazawaf/coraza-coreruleset/v4":
				d.CRS = v.Version
			}
		}
	}
	emit("catalog", d)
}
func emit(kind string, data any) {
	b, err := json.Marshal(data)
	if err == nil {
		fmt.Printf("%s %s\n", kind, b)
	}
}
