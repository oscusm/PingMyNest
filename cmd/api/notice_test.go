package main

import (
	"strings"
	"testing"
)

func TestSiteNoticeClean(t *testing.T) {
	for name, tc := range map[string]struct {
		in siteNotice
		ok bool
	}{
		"valid":            {siteNotice{Message: "Search is down.", Tone: "outage", Active: true}, true},
		"empty while off":  {siteNotice{Tone: "info"}, true},
		"empty while on":   {siteNotice{Message: " \n ", Tone: "info", Active: true}, false},
		"unknown tone":     {siteNotice{Message: "Hi", Tone: "purple"}, false},
		"characters count": {siteNotice{Message: strings.Repeat("é", maxNoticeLen), Tone: "info"}, true},
		"too long":         {siteNotice{Message: strings.Repeat("a", maxNoticeLen+1), Tone: "info"}, false},
	} {
		if problem := tc.in.clean(); (problem == "") != tc.ok {
			t.Errorf("%s: clean() = %q", name, problem)
		}
	}
	n := siteNotice{Message: "  two\n lines ", Tone: "info"}
	if n.clean(); n.Message != "two lines" {
		t.Errorf("message = %q", n.Message)
	}
}
