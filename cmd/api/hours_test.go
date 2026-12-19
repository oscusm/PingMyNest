package main

import (
	"testing"
	"time"

	"github.com/oscusm/PingMyNest/internal/hours"
)

func TestValidPushEndpoint(t *testing.T) {
	good := []string{
		"https://fcm.googleapis.com/fcm/send/abc123",
		"https://updates.push.services.mozilla.com/wpush/v2/gAAAA",
		"https://web.push.apple.com/QGx0",
		"https://wns2-bl2p.notify.windows.com/w/?token=AQ",
	}
	bad := []string{
		"http://fcm.googleapis.com/fcm/send/abc", // not https
		"https://evil.example/fcm.googleapis.com",
		"https://fcm.googleapis.com.evil.example/x",
		"https://notify.windows.com.evil.example/x",
		"https://169.254.169.254/latest/meta-data",
		"https://fcm.googleapis.com:8443/x", // odd port
		"https://user@fcm.googleapis.com/x",
		"not a url",
	}
	for _, u := range good {
		if !validPushEndpoint(u) {
			t.Errorf("should accept %s", u)
		}
	}
	for _, u := range bad {
		if validPushEndpoint(u) {
			t.Errorf("should refuse %s", u)
		}
	}
}

func TestStatusLabel(t *testing.T) {
	at := func(s string) time.Time {
		v, err := time.ParseInLocation("2006-01-02 15:04", s, hours.Zone)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	now := at("2026-12-21 09:00") // Monday
	cases := []struct {
		st   hours.Status
		want string
	}{
		{hours.Status{}, "No hours posted"},
		{hours.Status{Known: true, Open: true, Change: at("2026-12-21 22:30")}, "Closes 10:30 PM"},
		{hours.Status{Known: true, Open: true, Change: at("2026-12-22 02:00")}, "Closes tomorrow 2 AM"},
		{hours.Status{Known: true, Change: at("2026-12-21 18:00")}, "Opens 6 PM"},
		{hours.Status{Known: true, Change: at("2026-12-26 12:00")}, "Opens Sat Noon"},
		{hours.Status{Known: true}, "Closed"},
	}
	for _, c := range cases {
		if got := statusLabel(c.st, now); got != c.want {
			t.Errorf("got %q, want %q", got, c.want)
		}
	}
}
