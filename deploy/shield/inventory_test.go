package main

import (
	"github.com/corazawaf/coraza/v3/experimental"
	"testing"
)

func TestInventory(t *testing.T) {
	c := &catalog{}
	w, err := engine(config{catalog: c, mode: "enforce"})
	if err != nil {
		t.Fatal(err)
	}
	c.publish(w.(experimental.WAFWithRules))
	if c.Loaded == 0 || len(c.Groups["OmniDocs"]) != 4 {
		t.Fatal("missing rule inventory")
	}
}
