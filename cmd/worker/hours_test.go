package main

import (
	"strings"
	"testing"
)

const pageTpl = `<html><nav>Menu Admissions</nav>
<h2 class="sr-only">Page Content</h2>
<div class="content"><p>Payne Center Facility Hours</p>
<p><img title="Hours" src="/campus-recreation/_images/%s"></p>
<script>var tracking = "%s";</script>
<ul><li>Monday: 5-8pm</li></ul></div>
<h3>Program Schedules</h3><p>Last Updated %s</p><footer>© USM</footer></html>`

func page(img, script, updated string) string {
	s := strings.Replace(pageTpl, "%s", img, 1)
	s = strings.Replace(s, "%s", script, 1)
	return strings.Replace(s, "%s", updated, 1)
}

func TestMainContent(t *testing.T) {
	base := mainContent(page("pc_fall26.jpg", "a", "12/7/26"))
	if !strings.Contains(base, "img:/campus-recreation/_images/pc_fall26.jpg") || !strings.Contains(base, "Monday: 5-8pm") {
		t.Fatalf("missing hours content: %q", base)
	}
	if strings.Contains(base, "Admissions") || strings.Contains(base, "Last Updated") || strings.Contains(base, "tracking") {
		t.Fatalf("kept page chrome: %q", base)
	}
	if mainContent(page("pc_fall26.jpg", "b", "12/9/26")) != base {
		t.Error("script or Last Updated changes should not count as a change")
	}
	if mainContent(page("pc_spring27.jpg", "a", "12/7/26")) == base {
		t.Error("a new hours image should count as a change")
	}
}
