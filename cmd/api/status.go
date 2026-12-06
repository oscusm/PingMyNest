package main

import (
	"context"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	db "github.com/oscusm/PingMyNest/internal/db"
	"github.com/oscusm/PingMyNest/internal/status"
)

// /status is the public uptime page's data: the current state of every
// component (ours and USM's), 90 days of daily uptime, response times over
// the last 24 hours, and incidents. The worker records the checks.

const statusDays = 90

type statusDay struct {
	Date     string   `json:"date"` // YYYY-MM-DD, America/Chicago
	Up       int32    `json:"up"`
	Degraded int32    `json:"degraded"`
	Down     int32    `json:"down"`
	Uptime   *float64 `json:"uptime"` // null = no data that day
	AvgMs    *int32   `json:"avg_ms"`
}

type statusPoint struct {
	Hour  time.Time `json:"hour"`
	AvgMs int32     `json:"avg_ms"`
}

type statusComponent struct {
	ID          string        `json:"id"`
	Name        string        `json:"name"`
	Description string        `json:"description"`
	IntervalS   int           `json:"interval_s"` // how often it is checked
	State       status.State  `json:"state"`
	Detail      string        `json:"detail"`
	LatencyMs   *int32        `json:"latency_ms"`
	CheckedAt   *time.Time    `json:"checked_at"`
	Uptime      *float64      `json:"uptime"` // over the days with data
	Days        []statusDay   `json:"days"`   // oldest first, statusDays long
	Latency     []statusPoint `json:"latency_24h"`
}

type statusGroup struct {
	Name       string            `json:"name"`
	Components []statusComponent `json:"components"`
}

type statusIncident struct {
	ID         int64        `json:"id"`
	Component  string       `json:"component"`
	Name       string       `json:"name"`
	State      status.State `json:"state"`
	StartedAt  time.Time    `json:"started_at"`
	ResolvedAt *time.Time   `json:"resolved_at"`
	Detail     string       `json:"detail"`
}

type statusResponse struct {
	GeneratedAt time.Time        `json:"generated_at"`
	Timezone    string           `json:"timezone"`
	State       status.State     `json:"state"` // worst across components
	Groups      []statusGroup    `json:"groups"`
	Incidents   []statusIncident `json:"incidents"` // the last 14 days, newest first
}

func buildStatus(ctx context.Context, queries *db.Queries, now time.Time) (*statusResponse, error) {
	local := now.In(status.Zone)
	today := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
	first := today.AddDate(0, 0, -(statusDays - 1))

	daily, err := queries.StatusDailySince(ctx, pgtype.Date{Time: first, Valid: true})
	if err != nil {
		return nil, err
	}
	latest, err := queries.LatestStatusChecks(ctx)
	if err != nil {
		return nil, err
	}
	hourly, err := queries.StatusLatencyHourly(ctx, ts(now.Truncate(time.Hour).Add(-23*time.Hour)))
	if err != nil {
		return nil, err
	}
	incidents, err := queries.StatusIncidentsSince(ctx, ts(now.AddDate(0, 0, -14)))
	if err != nil {
		return nil, err
	}

	byDay := map[string]map[string]db.StatusDaily{}
	for _, d := range daily {
		if byDay[d.Component] == nil {
			byDay[d.Component] = map[string]db.StatusDaily{}
		}
		byDay[d.Component][d.Day.Time.Format(time.DateOnly)] = d
	}
	latestBy := map[string]db.LatestStatusChecksRow{}
	for _, l := range latest {
		latestBy[l.Component] = l
	}
	latencyBy := map[string][]statusPoint{}
	for _, h := range hourly {
		latencyBy[h.Component] = append(latencyBy[h.Component], statusPoint{Hour: h.Hour.Time, AvgMs: h.AvgMs})
	}

	res := &statusResponse{GeneratedAt: now, Timezone: status.Zone.String(), State: status.Up}
	groupIndex := map[string]int{}
	for _, c := range status.Components {
		sc := statusComponent{ID: c.ID, Name: c.Name, Description: c.Description,
			IntervalS: int(c.Every.Seconds()), State: status.Unknown}
		if l, ok := latestBy[c.ID]; ok {
			at := l.CheckedAt.Time
			sc.CheckedAt = &at
			if l.LatencyMs.Valid {
				ms := l.LatencyMs.Int32
				sc.LatencyMs = &ms
			}
			if now.Sub(at) <= 3*c.Every+time.Minute {
				sc.State, sc.Detail = status.State(l.State), l.Detail
			}
		}
		// The worker records every check, so when nothing is recent the worker
		// itself is what's down. Count that time on today's bar as it happens.
		var liveDown int32
		if c.ID == status.Worker && sc.CheckedAt == nil {
			if last, err := queries.LastStatusCheckAt(ctx, status.Worker); err == nil && last.Valid {
				at := last.Time
				sc.CheckedAt = &at
			}
		}
		if c.ID == status.Worker && sc.State == status.Unknown && sc.CheckedAt != nil {
			sc.State, sc.Detail = status.Down, "The seat watcher has stopped reporting."
			for _, d := range status.SplitByDay(*sc.CheckedAt, now) {
				if d.Day.Equal(today) {
					liveDown = int32(d.Minutes)
				}
			}
		}

		var sumUp, sumAll int64
		sc.Days = make([]statusDay, statusDays)
		for i := range sc.Days {
			date := first.AddDate(0, 0, i).Format(time.DateOnly)
			d := byDay[c.ID][date]
			if i == statusDays-1 {
				d.Down += liveDown
			}
			day := statusDay{Date: date, Up: d.Up, Degraded: d.Degraded, Down: d.Down}
			if total := d.Up + d.Degraded + d.Down; total > 0 {
				// degraded still works, so it counts as up time (the day's
				// color still shows it)
				u := float64(d.Up+d.Degraded) / float64(total)
				day.Uptime = &u
				sumUp += int64(d.Up + d.Degraded)
				sumAll += int64(total)
			}
			if d.LatencyN > 0 {
				ms := int32(d.LatencySum / int64(d.LatencyN))
				day.AvgMs = &ms
			}
			sc.Days[i] = day
		}
		if sumAll > 0 {
			u := float64(sumUp) / float64(sumAll)
			sc.Uptime = &u
		}
		sc.Latency = latencyBy[c.ID]
		if sc.Latency == nil {
			sc.Latency = []statusPoint{}
		}

		res.State = worse(res.State, sc.State)
		gi, ok := groupIndex[c.Group]
		if !ok {
			gi = len(res.Groups)
			groupIndex[c.Group] = gi
			res.Groups = append(res.Groups, statusGroup{Name: c.Group})
		}
		res.Groups[gi].Components = append(res.Groups[gi].Components, sc)
	}

	res.Incidents = make([]statusIncident, 0, len(incidents))
	for _, inc := range incidents {
		name := inc.Component
		if c, ok := status.Lookup(inc.Component); ok {
			name = c.Name
		}
		si := statusIncident{
			ID: inc.ID, Component: inc.Component, Name: name, State: status.State(inc.State),
			StartedAt: inc.StartedAt.Time, Detail: inc.Detail,
		}
		if inc.ResolvedAt.Valid {
			at := inc.ResolvedAt.Time
			si.ResolvedAt = &at
		}
		res.Incidents = append(res.Incidents, si)
	}
	return res, nil
}

// worse ranks down > degraded > up; unknown (no data yet) never raises the
// overall state.
func worse(a, b status.State) status.State {
	rank := map[status.State]int{status.Up: 0, status.Unknown: 0, status.Degraded: 1, status.Down: 2}
	if rank[b] > rank[a] {
		return b
	}
	return a
}

// statusHandler serves buildStatus, cached briefly: the page polls it.
func statusHandler(queries *db.Queries) http.HandlerFunc {
	const ttl = 15 * time.Second
	var (
		mu      sync.Mutex
		cached  *statusResponse
		expires time.Time
	)
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		mu.Lock()
		defer mu.Unlock()
		if cached == nil || time.Now().After(expires) {
			s, err := buildStatus(r.Context(), queries, time.Now())
			if err != nil {
				log.Println("status:", err)
				writeError(w, http.StatusInternalServerError, "error loading status")
				return
			}
			cached, expires = s, time.Now().Add(ttl)
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, http.StatusOK, cached)
	}
}
