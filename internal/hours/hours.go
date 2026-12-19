// Package hours works out when campus places are open on a given day, from
// weekly schedules (a semester, or a shorter interim stretch) and one-off
// exceptions (breaks, holidays, game days). It is pure: callers load the rows
// and pass them in, so the rules are easy to test.
package hours

import (
	"fmt"
	"slices"
	"time"
	_ "time/tzdata" // Zone must load even where the OS has no zoneinfo
)

// Zone is USM's time zone; every date and clock time here is in it.
var Zone = mustZone("America/Chicago")

func mustZone(name string) *time.Location {
	loc, err := time.LoadLocation(name)
	if err != nil {
		panic(err)
	}
	return loc
}

// Clock is minutes after midnight, 0 to 1439.
type Clock int

// ClockOf reads hours and minutes; out-of-range values are an error.
func ClockOf(h, m int) (Clock, error) {
	if h < 0 || h > 23 || m < 0 || m > 59 {
		return 0, fmt.Errorf("invalid time %02d:%02d", h, m)
	}
	return Clock(h*60 + m), nil
}

// ParseClock reads "HH:MM" (24-hour).
func ParseClock(s string) (Clock, error) {
	t, err := time.Parse("15:04", s)
	if err != nil {
		return 0, fmt.Errorf("invalid time %q, want HH:MM", s)
	}
	return Clock(t.Hour()*60 + t.Minute()), nil
}

// String is "HH:MM", the form the API sends and accepts.
func (c Clock) String() string { return fmt.Sprintf("%02d:%02d", int(c)/60, int(c)%60) }

// Label is the friendly form: "6 AM", "10:30 PM", "Noon", "Midnight".
func (c Clock) Label() string {
	h, m := int(c)/60, int(c)%60
	switch {
	case h == 0 && m == 0:
		return "Midnight"
	case h == 12 && m == 0:
		return "Noon"
	}
	suffix := "AM"
	if h >= 12 {
		suffix = "PM"
	}
	h12 := h % 12
	if h12 == 0 {
		h12 = 12
	}
	if m == 0 {
		return fmt.Sprintf("%d %s", h12, suffix)
	}
	return fmt.Sprintf("%d:%02d %s", h12, m, suffix)
}

// Window is one opening. Closes at or before Opens means it runs past
// midnight into the next day (Opens 22:00, Closes 02:00).
type Window struct {
	Opens  Clock
	Closes Clock
}

func (w Window) overnight() bool { return w.Closes <= w.Opens }

// Label is "6 AM – 10:30 PM".
func (w Window) Label() string { return w.Opens.Label() + " – " + w.Closes.Label() }

// Date is a calendar day: midnight UTC, the way pgtype.Date carries it.
type Date = time.Time

// DateOf is the calendar day of t in USM's time zone.
func DateOf(t time.Time) Date {
	y, m, d := t.In(Zone).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

// ClockAt is the time of day of t in USM's time zone.
func ClockAt(t time.Time) Clock {
	t = t.In(Zone)
	return Clock(t.Hour()*60 + t.Minute())
}

// Schedule is weekly hours from Start to End, both inclusive.
type Schedule struct {
	ID      int32
	PlaceID int32
	Label   string
	Start   Date
	End     Date
	// Windows[weekday]; a weekday with none is closed.
	Windows [7][]Window
}

func (s Schedule) covers(d Date) bool  { return !d.Before(s.Start) && !d.After(s.End) }
func (s Schedule) span() time.Duration { return s.End.Sub(s.Start) }

// Exception overrides every day from Start to End: closed, or one window.
type Exception struct {
	ID      int32
	PlaceID int32
	Start   Date
	End     Date
	Closed  bool
	Window  Window
	Note    string
}

func (e Exception) covers(d Date) bool { return !d.Before(e.Start) && !d.After(e.End) }

// Day is one place's hours on one date.
type Day struct {
	Date Date
	// Known: some schedule or exception covers the day. Unknown days have no
	// hours entered and must not be shown as closed.
	Known   bool
	Windows []Window // empty and Known: closed all day
	// Label of the schedule in effect ("Fall 2026"), if any.
	Label string
	// Exception that applied, if any.
	Exception *Exception
	// Usual is what the main (longest) schedule says for this weekday,
	// ignoring interim schedules and exceptions; UsualKnown if one covers it.
	Usual      []Window
	UsualKnown bool
}

// Closed reports a known day with no opening.
func (d Day) Closed() bool { return d.Known && len(d.Windows) == 0 }

// Note says why the day is different: the exception's note, or on an
// unusual day under an interim schedule, that schedule's label ("Holiday
// Break"). Empty on ordinary days.
func (d Day) Note() string {
	if d.Exception != nil && d.Exception.Note != "" {
		return d.Exception.Note
	}
	if d.Unusual() {
		return d.Label
	}
	return ""
}

// Unusual reports a day worth telling people about: hours differ from the
// main schedule's, or an exception applies where there is no main schedule
// (a closure during a break between semesters).
func (d Day) Unusual() bool {
	if !d.Known {
		return false
	}
	if !d.UsualKnown {
		return d.Exception != nil
	}
	return !sameWindows(d.Windows, d.Usual)
}

// Resolve works out one place's hours on date d. scheds and excs may include
// other places' rows; only placeID's are used.
func Resolve(placeID int32, d Date, scheds []Schedule, excs []Exception) Day {
	day := Day{Date: d}
	wd := d.Weekday()

	var narrow, wide *Schedule
	for i := range scheds {
		s := &scheds[i]
		if s.PlaceID != placeID || !s.covers(d) {
			continue
		}
		// shortest range wins; on a tie, the later-created (higher id) one
		if narrow == nil || s.span() < narrow.span() || (s.span() == narrow.span() && s.ID > narrow.ID) {
			narrow = s
		}
		if wide == nil || s.span() > wide.span() || (s.span() == wide.span() && s.ID > wide.ID) {
			wide = s
		}
	}
	if wide != nil {
		day.UsualKnown = true
		day.Usual = sortedWindows(wide.Windows[wd])
	}
	if narrow != nil {
		day.Known = true
		day.Label = narrow.Label
		day.Windows = sortedWindows(narrow.Windows[wd])
	}

	// the most recently added exception covering the day wins
	var exc *Exception
	for i := range excs {
		e := &excs[i]
		if e.PlaceID == placeID && e.covers(d) && (exc == nil || e.ID > exc.ID) {
			exc = e
		}
	}
	if exc != nil {
		day.Known = true
		day.Exception = exc
		day.Windows = nil
		if !exc.Closed {
			day.Windows = []Window{exc.Window}
		}
	}
	return day
}

func sortedWindows(ws []Window) []Window {
	out := slices.Clone(ws)
	slices.SortFunc(out, func(a, b Window) int { return int(a.Opens) - int(b.Opens) })
	return out
}

func sameWindows(a, b []Window) bool {
	return slices.Equal(sortedWindows(a), sortedWindows(b))
}

// Status is whether a place is open at a moment, and when that changes.
type Status struct {
	// Known is false when no hours cover today.
	Known bool
	Open  bool
	// Change is when it next closes (if open) or opens (if closed), within
	// the next week; zero if unknown or never.
	Change time.Time
}

// StatusAt reports whether placeID is open at instant now. days must hold
// consecutive Days starting the day before now's date (for windows running
// past midnight) and should run a week past it, to find the next opening.
func StatusAt(now time.Time, days []Day) Status {
	today := DateOf(now)
	clock := ClockAt(now)
	idx := -1
	for i, d := range days {
		if d.Date.Equal(today) {
			idx = i
			break
		}
	}
	if idx < 0 {
		return Status{}
	}
	st := Status{Known: days[idx].Known}

	// still open from yesterday's overnight window?
	if idx > 0 {
		for _, w := range days[idx-1].Windows {
			if w.overnight() && clock < w.Closes {
				st.Open, st.Known = true, true
				st.Change = at(today, w.Closes)
				return st
			}
		}
	}
	for _, w := range days[idx].Windows {
		if clock >= w.Opens && (w.overnight() || clock < w.Closes) {
			st.Open = true
			closeDay := today
			if w.overnight() {
				closeDay = today.AddDate(0, 0, 1)
			}
			st.Change = at(closeDay, w.Closes)
			return st
		}
	}
	// closed: the next opening today or on a following day
	for i := idx; i < len(days); i++ {
		for _, w := range days[i].Windows {
			if i == idx && w.Opens <= clock {
				continue
			}
			st.Change = at(days[i].Date, w.Opens)
			return st
		}
	}
	return st
}

// at is clock c on date d, as an instant in USM's time zone.
func at(d Date, c Clock) time.Time {
	return time.Date(d.Year(), d.Month(), d.Day(), int(c)/60, int(c)%60, 0, 0, Zone)
}

// Summary is one line for a day: "6 AM – 10:30 PM", "Closed", "No hours posted".
func (d Day) Summary() string {
	if !d.Known {
		return "No hours posted"
	}
	if len(d.Windows) == 0 {
		return "Closed"
	}
	s := ""
	for i, w := range d.Windows {
		if i > 0 {
			s += ", "
		}
		s += w.Label()
	}
	return s
}

// UsualSummary is Summary for the main schedule's hours.
func (d Day) UsualSummary() string {
	return Day{Known: d.UsualKnown, Windows: d.Usual}.Summary()
}
