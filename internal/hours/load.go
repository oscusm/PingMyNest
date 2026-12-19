package hours

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	db "github.com/oscusm/PingMyNest/internal/db"
	"github.com/oscusm/PingMyNest/internal/notify"
)

// Data is every place with the schedules and exceptions touching a date range.
type Data struct {
	Places     []db.Place
	Schedules  []Schedule
	Exceptions []Exception
}

// Load reads places and the hours rows that touch [from, to].
func Load(ctx context.Context, q *db.Queries, from, to Date) (Data, error) {
	places, err := q.ListPlaces(ctx)
	if err != nil {
		return Data{}, err
	}
	rng := db.ListSchedulesBetweenParams{FromDay: PgDate(from), ToDay: PgDate(to)}
	srows, err := q.ListSchedulesBetween(ctx, rng)
	if err != nil {
		return Data{}, err
	}
	ids := make([]int32, len(srows))
	for i, s := range srows {
		ids[i] = s.ID
	}
	hrows, err := q.ListScheduleHours(ctx, ids)
	if err != nil {
		return Data{}, err
	}
	erows, err := q.ListExceptionsBetween(ctx, db.ListExceptionsBetweenParams{FromDay: rng.FromDay, ToDay: rng.ToDay})
	if err != nil {
		return Data{}, err
	}
	return Data{Places: places, Schedules: Schedules(srows, hrows), Exceptions: Exceptions(erows)}, nil
}

// Schedules joins schedule rows with their opening windows.
func Schedules(rows []db.PlaceSchedule, hourRows []db.PlaceScheduleHour) []Schedule {
	byID := make(map[int32]int, len(rows))
	out := make([]Schedule, len(rows))
	for i, r := range rows {
		out[i] = Schedule{ID: r.ID, PlaceID: r.PlaceID, Label: r.Label, Start: r.StartsOn.Time, End: r.EndsOn.Time}
		byID[r.ID] = i
	}
	for _, h := range hourRows {
		i, ok := byID[h.ScheduleID]
		if !ok || h.Weekday < 0 || h.Weekday > 6 {
			continue
		}
		out[i].Windows[h.Weekday] = append(out[i].Windows[h.Weekday], Window{Opens: ClockOfPg(h.OpensAt), Closes: ClockOfPg(h.ClosesAt)})
	}
	return out
}

// Exceptions converts exception rows.
func Exceptions(rows []db.PlaceException) []Exception {
	out := make([]Exception, len(rows))
	for i, r := range rows {
		out[i] = Exception{
			ID: r.ID, PlaceID: r.PlaceID, Start: r.StartsOn.Time, End: r.EndsOn.Time, Closed: r.Closed, Note: r.Note,
			Window: Window{Opens: ClockOfPg(r.OpensAt), Closes: ClockOfPg(r.ClosesAt)},
		}
	}
	return out
}

// Days resolves placeID for n consecutive days from start.
func (d Data) Days(placeID int32, start Date, n int) []Day {
	out := make([]Day, n)
	for i := range out {
		out[i] = Resolve(placeID, start.AddDate(0, 0, i), d.Schedules, d.Exceptions)
	}
	return out
}

// ClockOfPg reads a TIME column; NULL is midnight.
func ClockOfPg(t pgtype.Time) Clock {
	if !t.Valid {
		return 0
	}
	return Clock(t.Microseconds / int64(time.Minute/time.Microsecond))
}

// PgTime is a TIME column value.
func PgTime(c Clock) pgtype.Time {
	return pgtype.Time{Microseconds: int64(c) * int64(time.Minute/time.Microsecond), Valid: true}
}

// PgDate is a DATE column value.
func PgDate(d Date) pgtype.Date { return pgtype.Date{Time: d, Valid: true} }

// ParseDate reads "YYYY-MM-DD".
func ParseDate(s string) (Date, error) { return time.Parse(time.DateOnly, s) }

// DigestLines is the morning note for the chosen places on date d, in the
// places' display order. Inactive and unknown places are left out.
func (d Data) DigestLines(placeIDs []int32, date Date) []notify.HoursLine {
	want := make(map[int32]bool, len(placeIDs))
	for _, id := range placeIDs {
		want[id] = true
	}
	var lines []notify.HoursLine
	for _, p := range d.Places {
		if !p.Active || !want[p.ID] {
			continue
		}
		day := Resolve(p.ID, date, d.Schedules, d.Exceptions)
		if !day.Known {
			continue
		}
		lines = append(lines, notify.HoursLine{
			Name: p.Name, Hours: day.Summary(), Usual: day.UsualSummary(), Note: day.Note(), Unusual: day.Unusual(),
		})
	}
	return lines
}

// AnyUnusual reports whether any line is unusual.
func AnyUnusual(lines []notify.HoursLine) bool {
	for _, l := range lines {
		if l.Unusual {
			return true
		}
	}
	return false
}

// DayLabel is "Monday, Dec 21".
func DayLabel(d Date) string { return d.Format("Monday, Jan 2") }
