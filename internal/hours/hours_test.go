package hours

import (
	"testing"
	"time"
)

func date(s string) Date {
	d, err := time.Parse("2006-01-02", s)
	if err != nil {
		panic(err)
	}
	return d
}

func win(opens, closes string) Window {
	o, err := ParseClock(opens)
	if err != nil {
		panic(err)
	}
	c, err := ParseClock(closes)
	if err != nil {
		panic(err)
	}
	return Window{Opens: o, Closes: c}
}

// central is a wall-clock time in USM's zone.
func central(s string) time.Time {
	t, err := time.ParseInLocation("2006-01-02 15:04", s, Zone)
	if err != nil {
		panic(err)
	}
	return t
}

func weekly(id int32, label, start, end string, weekday, weekend []Window) Schedule {
	s := Schedule{ID: id, PlaceID: 1, Label: label, Start: date(start), End: date(end)}
	for wd := time.Sunday; wd <= time.Saturday; wd++ {
		if wd == time.Saturday || wd == time.Sunday {
			s.Windows[wd] = weekend
		} else {
			s.Windows[wd] = weekday
		}
	}
	return s
}

var (
	fall    = weekly(1, "Fall 2026", "2026-08-17", "2026-12-22", []Window{win("06:00", "22:30")}, []Window{win("12:00", "18:00")})
	interim = weekly(2, "Winter interim", "2026-12-11", "2026-12-22", []Window{win("08:00", "20:00")}, nil)
	breakEx = Exception{ID: 1, PlaceID: 1, Start: date("2026-12-23"), End: date("2027-01-02"), Closed: true, Note: "Winter break"}
)

func TestClockLabel(t *testing.T) {
	cases := map[string]string{"00:00": "Midnight", "12:00": "Noon", "06:00": "6 AM", "22:30": "10:30 PM", "12:15": "12:15 PM", "00:30": "12:30 AM"}
	for in, want := range cases {
		c, _ := ParseClock(in)
		if got := c.Label(); got != want {
			t.Errorf("%s: got %q, want %q", in, got, want)
		}
	}
	if _, err := ParseClock("25:00"); err == nil {
		t.Error("25:00 should not parse")
	}
}

func TestResolve(t *testing.T) {
	scheds := []Schedule{fall, interim}
	excs := []Exception{breakEx}

	t.Run("regular semester day is usual", func(t *testing.T) {
		d := Resolve(1, date("2026-11-02"), scheds, excs) // Monday
		if !d.Known || d.Summary() != "6 AM – 10:30 PM" || d.Unusual() {
			t.Fatalf("got %q unusual=%v", d.Summary(), d.Unusual())
		}
		if d.Label != "Fall 2026" {
			t.Errorf("label %q", d.Label)
		}
	})

	t.Run("interim beats the semester and is unusual", func(t *testing.T) {
		d := Resolve(1, date("2026-12-14"), scheds, excs) // Monday
		if d.Summary() != "8 AM – 8 PM" || !d.Unusual() || d.Label != "Winter interim" {
			t.Fatalf("got %q label=%q unusual=%v", d.Summary(), d.Label, d.Unusual())
		}
		if d.UsualSummary() != "6 AM – 10:30 PM" {
			t.Errorf("usual %q", d.UsualSummary())
		}
		if d.Note() != "Winter interim" {
			t.Errorf("an interim day should explain itself, got note %q", d.Note())
		}
		if n := Resolve(1, date("2026-11-02"), scheds, excs).Note(); n != "" {
			t.Errorf("an ordinary day has no note, got %q", n)
		}
	})

	t.Run("interim weekend closed", func(t *testing.T) {
		d := Resolve(1, date("2026-12-19"), scheds, excs) // Saturday
		if !d.Closed() || !d.Unusual() {
			t.Fatalf("got %q unusual=%v", d.Summary(), d.Unusual())
		}
	})

	t.Run("break with no semester schedule is unusual", func(t *testing.T) {
		d := Resolve(1, date("2026-12-25"), scheds, excs)
		if !d.Closed() || !d.Unusual() || d.Note() != "Winter break" {
			t.Fatalf("got %q unusual=%v note=%q", d.Summary(), d.Unusual(), d.Note())
		}
	})

	t.Run("nothing entered is unknown, not closed", func(t *testing.T) {
		d := Resolve(1, date("2027-02-01"), scheds, excs)
		if d.Known || d.Closed() || d.Unusual() || d.Summary() != "No hours posted" {
			t.Fatalf("got %+v", d)
		}
	})

	t.Run("other places' rows are ignored", func(t *testing.T) {
		d := Resolve(2, date("2026-11-02"), scheds, excs)
		if d.Known {
			t.Fatalf("got %+v", d)
		}
	})

	t.Run("an exception that matches the usual hours is not unusual", func(t *testing.T) {
		same := Exception{ID: 5, PlaceID: 1, Start: date("2026-11-03"), End: date("2026-11-03"), Window: win("06:00", "22:30")}
		d := Resolve(1, date("2026-11-03"), scheds, []Exception{same})
		if d.Unusual() {
			t.Fatal("should be usual")
		}
	})

	t.Run("newest exception wins", func(t *testing.T) {
		game := Exception{ID: 9, PlaceID: 1, Start: date("2026-12-26"), End: date("2026-12-26"), Window: win("09:00", "13:00"), Note: "Bowl game"}
		d := Resolve(1, date("2026-12-26"), scheds, []Exception{breakEx, game})
		if d.Summary() != "9 AM – 1 PM" || d.Note() != "Bowl game" {
			t.Fatalf("got %q %q", d.Summary(), d.Note())
		}
	})
}

func days(placeID int32, from string, n int, scheds []Schedule, excs []Exception) []Day {
	out := make([]Day, n)
	for i := range out {
		out[i] = Resolve(placeID, date(from).AddDate(0, 0, i), scheds, excs)
	}
	return out
}

func TestStatusAt(t *testing.T) {
	scheds := []Schedule{fall}
	ds := days(1, "2026-11-01", 10, scheds, nil) // Sunday Nov 1 ..

	cases := []struct {
		now    string
		open   bool
		change string
	}{
		{"2026-11-02 05:59", false, "2026-11-02 06:00"},
		{"2026-11-02 06:00", true, "2026-11-02 22:30"},
		{"2026-11-02 22:30", false, "2026-11-03 06:00"},
		{"2026-11-06 23:00", false, "2026-11-07 12:00"}, // Friday night → Saturday noon
	}
	for _, c := range cases {
		st := StatusAt(central(c.now), ds)
		if !st.Known || st.Open != c.open || !st.Change.Equal(central(c.change)) {
			t.Errorf("%s: got open=%v change=%s, want open=%v change=%s", c.now, st.Open, st.Change, c.open, c.change)
		}
	}
}

func TestStatusAtOvernight(t *testing.T) {
	late := weekly(1, "Late", "2026-11-01", "2026-11-30", []Window{win("18:00", "02:00")}, nil)
	ds := days(1, "2026-11-01", 10, []Schedule{late}, nil)

	st := StatusAt(central("2026-11-03 01:00"), ds) // Tuesday 1 AM, from Monday night
	if !st.Open || !st.Change.Equal(central("2026-11-03 02:00")) {
		t.Fatalf("got %+v", st)
	}
	st = StatusAt(central("2026-11-03 23:00"), ds)
	if !st.Open || !st.Change.Equal(central("2026-11-04 02:00")) {
		t.Fatalf("got %+v", st)
	}
	st = StatusAt(central("2026-11-03 03:00"), ds)
	if st.Open || !st.Change.Equal(central("2026-11-03 18:00")) {
		t.Fatalf("got %+v", st)
	}
}

func TestStatusUnknown(t *testing.T) {
	ds := days(1, "2027-03-01", 8, []Schedule{fall}, nil)
	st := StatusAt(central("2027-03-02 10:00"), ds)
	if st.Known || st.Open || !st.Change.IsZero() {
		t.Fatalf("got %+v", st)
	}
}

func TestDateOfUsesCentral(t *testing.T) {
	// 03:00 UTC on Dec 20 is still Dec 19 in Hattiesburg
	got := DateOf(time.Date(2026, 12, 20, 3, 0, 0, 0, time.UTC))
	if !got.Equal(date("2026-12-19")) {
		t.Fatalf("got %s", got)
	}
}
