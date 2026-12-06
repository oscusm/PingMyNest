package status

import (
	"testing"
	"time"
)

func TestSplitByDay(t *testing.T) {
	// 23:30 to 01:15 the next day, Chicago time
	from := time.Date(2026, 12, 6, 23, 30, 0, 0, Zone)
	to := time.Date(2026, 12, 7, 1, 15, 0, 0, Zone)
	got := SplitByDay(from, to)
	if len(got) != 2 {
		t.Fatalf("want 2 days, got %+v", got)
	}
	if got[0].Minutes != 30 || got[0].Day != time.Date(2026, 12, 6, 0, 0, 0, 0, time.UTC) {
		t.Errorf("first day: %+v", got[0])
	}
	if got[1].Minutes != 75 || got[1].Day != time.Date(2026, 12, 7, 0, 0, 0, 0, time.UTC) {
		t.Errorf("second day: %+v", got[1])
	}
	if got := SplitByDay(to, from); len(got) != 0 {
		t.Errorf("backwards span: %+v", got)
	}
}

func TestClassify(t *testing.T) {
	cases := []struct {
		code    int
		latency time.Duration
		want    State
	}{
		{200, time.Second, Up},
		{302, time.Second, Up},
		{200, 5 * time.Second, Degraded},
		{404, time.Second, Down},
		{503, time.Second, Down},
	}
	for _, c := range cases {
		if got := Classify(c.code, c.latency, 3*time.Second).State; got != c.want {
			t.Errorf("Classify(%d, %s) = %s, want %s", c.code, c.latency, got, c.want)
		}
	}
}
