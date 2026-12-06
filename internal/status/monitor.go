package status

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	db "github.com/oscusm/PingMyNest/internal/db"
)

// Result is the outcome of one check.
type Result struct {
	State   State
	Latency time.Duration // 0 = not measured
	Detail  string
}

// Probe checks one component.
type Probe struct {
	Component string
	Every     time.Duration
	Check     func(ctx context.Context) Result
}

// failuresToOpen is how many bad checks in a row open an incident, so a
// single slow response doesn't put one on the page.
const failuresToOpen = 2

// Monitor records checks and keeps incidents in step with them.
type Monitor struct {
	queries *db.Queries

	mu      sync.Mutex
	streaks map[string]streak
}

type streak struct {
	bad     int
	since   time.Time
	worst   State
	opened  bool
	checked bool // at least one check since start
}

func NewMonitor(queries *db.Queries) *Monitor {
	return &Monitor{queries: queries, streaks: map[string]streak{}}
}

// Record stores one check and opens or resolves the component's incident.
func (m *Monitor) Record(ctx context.Context, component string, r Result) {
	var latency pgtype.Int4
	if r.Latency > 0 {
		latency = pgtype.Int4{Int32: int32(r.Latency.Milliseconds()), Valid: true}
	}
	err := m.queries.RecordStatusCheck(ctx, db.RecordStatusCheckParams{
		Component: component, State: string(r.State), LatencyMs: latency, Detail: r.Detail,
	})
	if err != nil {
		log.Printf("status: recording %s: %v", component, err)
		return
	}

	m.mu.Lock()
	s := m.streaks[component]
	first := !s.checked
	s.checked = true
	if r.State == Up {
		wasOpen := s.opened
		m.streaks[component] = streak{checked: true}
		m.mu.Unlock()
		// first check after a restart: an incident may still be open from
		// before it, and this good check ends it
		if wasOpen || first {
			if err := m.queries.ResolveStatusIncident(ctx, component); err != nil {
				log.Printf("status: resolving %s incident: %v", component, err)
			}
		}
		return
	}
	if s.bad == 0 {
		s.since = time.Now()
		s.worst = r.State
	}
	s.bad++
	if r.State == Down {
		s.worst = Down
	}
	open := s.bad >= failuresToOpen
	if open {
		s.opened = true
	}
	m.streaks[component] = s
	since, worst := s.since, s.worst
	m.mu.Unlock()

	if open {
		err := m.queries.OpenStatusIncident(ctx, db.OpenStatusIncidentParams{
			Component: component, State: string(worst),
			StartedAt: pgtype.Timestamptz{Time: since, Valid: true}, Detail: r.Detail,
		})
		if err != nil {
			log.Printf("status: opening %s incident: %v", component, err)
		}
	}
}

// startupGrace: right after the worker starts (a deploy, or the dev script),
// its neighbours may still be booting. A failed check in this window is
// retried instead of recorded, so restarts don't paint fake outages.
const startupGrace = 90 * time.Second

// Run checks p every p.Every until ctx ends.
func (m *Monitor) Run(ctx context.Context, p Probe) {
	started := time.Now()
	check := func() Result {
		cctx, cancel := context.WithTimeout(ctx, 20*time.Second)
		defer cancel()
		return p.Check(cctx)
	}
	t := time.NewTicker(p.Every)
	defer t.Stop()
	for {
		r := check()
		for r.State != Up && time.Since(started) < startupGrace {
			select {
			case <-ctx.Done():
				return
			case <-time.After(10 * time.Second):
			}
			r = check()
		}
		m.Record(ctx, p.Component, r)
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// BackfillGap counts the time since component's last recorded check as down
// time, if it is longer than allowed. The worker calls it for itself at
// startup: while it was not running, nothing could record that it wasn't.
func (m *Monitor) BackfillGap(ctx context.Context, component, detail string, allowed time.Duration) {
	last, err := m.queries.LastStatusCheckAt(ctx, component)
	if err != nil || !last.Valid {
		return // first run
	}
	now := time.Now()
	if now.Sub(last.Time) <= allowed {
		return
	}
	for _, d := range SplitByDay(last.Time, now) {
		err := m.queries.AddStatusDowntime(ctx, db.AddStatusDowntimeParams{
			Component: component,
			Day:       pgtype.Date{Time: d.Day, Valid: true},
			Minutes:   int32(d.Minutes),
		})
		if err != nil {
			log.Printf("status: backfilling %s downtime: %v", component, err)
		}
	}
	err = m.queries.InsertResolvedStatusIncident(ctx, db.InsertResolvedStatusIncidentParams{
		Component:  component,
		StartedAt:  last,
		ResolvedAt: pgtype.Timestamptz{Time: now, Valid: true},
		Detail:     detail,
	})
	if err != nil {
		log.Printf("status: recording %s gap: %v", component, err)
	}
}

// DayMinutes is a span of minutes that fall on one status day.
type DayMinutes struct {
	Day     time.Time // midnight, as a UTC date (what pgtype.Date wants)
	Minutes int
}

// SplitByDay splits [from, to) into whole minutes per day in Zone.
func SplitByDay(from, to time.Time) []DayMinutes {
	var out []DayMinutes
	from, to = from.In(Zone), to.In(Zone)
	for from.Before(to) {
		y, mo, d := from.Date()
		next := time.Date(y, mo, d+1, 0, 0, 0, 0, Zone)
		end := to
		if next.Before(end) {
			end = next
		}
		if n := int(end.Sub(from) / time.Minute); n > 0 {
			out = append(out, DayMinutes{Day: time.Date(y, mo, d, 0, 0, 0, 0, time.UTC), Minutes: n})
		}
		from = next
	}
	return out
}

// HTTPCheck GETs url. 2xx and 3xx are up (degraded when slower than slow),
// anything else, or no answer, is down.
func HTTPCheck(client *http.Client, url, userAgent string, slow time.Duration) func(context.Context) Result {
	return func(ctx context.Context) Result {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
		if err != nil {
			return Result{State: Down, Detail: err.Error()}
		}
		req.Header.Set("User-Agent", userAgent)
		start := time.Now()
		resp, err := client.Do(req)
		latency := time.Since(start)
		if err != nil {
			return Result{State: Down, Latency: latency, Detail: Describe(err)}
		}
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<20))
		resp.Body.Close()
		return Classify(resp.StatusCode, latency, slow)
	}
}

// Classify turns an HTTP status and response time into a Result.
func Classify(code int, latency, slow time.Duration) Result {
	switch {
	case code >= 400 || code < 200:
		return Result{State: Down, Latency: latency, Detail: fmt.Sprintf("HTTP %d", code)}
	case slow > 0 && latency > slow:
		return Result{State: Degraded, Latency: latency, Detail: fmt.Sprintf("slow: %s", latency.Round(100*time.Millisecond))}
	}
	return Result{State: Up, Latency: latency}
}

// ResendCheck confirms Resend's API answers and still accepts our key. A
// sending-only key can't list domains, and Resend says so with a 401 naming
// "restricted_api_key": that still proves both.
func ResendCheck(client *http.Client, apiKey string) func(context.Context) Result {
	return func(ctx context.Context) Result {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.resend.com/domains", nil)
		if err != nil {
			return Result{State: Down, Detail: err.Error()}
		}
		req.Header.Set("Authorization", "Bearer "+apiKey)
		start := time.Now()
		resp, err := client.Do(req)
		latency := time.Since(start)
		if err != nil {
			return Result{State: Down, Latency: latency, Detail: Describe(err)}
		}
		defer resp.Body.Close()
		if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
			var body struct {
				Name string `json:"name"`
			}
			_ = json.NewDecoder(io.LimitReader(resp.Body, 1<<16)).Decode(&body)
			if body.Name == "restricted_api_key" {
				return Result{State: Up, Latency: latency}
			}
			return Result{State: Down, Latency: latency, Detail: "API key rejected"}
		}
		if resp.StatusCode == http.StatusTooManyRequests {
			return Result{State: Up, Latency: latency} // answering, just busy with our sends
		}
		return Classify(resp.StatusCode, latency, 5*time.Second)
	}
}

// Describe shortens a transport error for the page.
func Describe(err error) string {
	if err == nil {
		return ""
	}
	if errors.Is(err, context.DeadlineExceeded) || isTimeout(err) {
		return "timed out"
	}
	var uerr *url.Error
	if errors.As(err, &uerr) {
		err = uerr.Err // drop the "Get <url>:" prefix
	}
	msg := err.Error()
	switch {
	case strings.Contains(msg, "connection refused"):
		return "connection refused"
	case strings.Contains(msg, "no such host"):
		return "DNS lookup failed"
	case strings.Contains(msg, "certificate"):
		return "TLS certificate error"
	}
	if len(msg) > 160 {
		msg = msg[:160]
	}
	return msg
}

func isTimeout(err error) bool {
	t, ok := err.(interface{ Timeout() bool })
	return ok && t.Timeout()
}
