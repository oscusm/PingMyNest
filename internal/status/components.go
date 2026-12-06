// Package status monitors PingMyNest and the USM (SOAR) services it depends
// on, for the public /status page. The worker runs the probes and records
// every check; the API reads the history back out.
package status

import "time"

// State of one check or one component.
type State string

const (
	Up       State = "up"
	Degraded State = "degraded"
	Down     State = "down"
	Unknown  State = "unknown" // no recent check (only ever computed, never stored)
)

// Component IDs, as stored in status_checks.component.
const (
	Website     = "website"
	API         = "api"
	Database    = "database"
	Worker      = "worker"
	Email       = "email"
	SOARPortal  = "soar_portal"
	ClassSearch = "class_search"
)

// Component is one row on the status page.
type Component struct {
	ID          string
	Group       string
	Name        string
	Description string
	// Every is how often the worker checks it; a component with no check for
	// a few intervals shows as unknown (the worker itself shows as down).
	Every time.Duration
}

// Groups, in page order.
const (
	GroupApp  = "PingMyNest"
	GroupSOAR = "USM SOAR"
)

// Components, in page order.
var Components = []Component{
	{Website, GroupApp, "Website", "pingmynest.lol: search, schedule builder, and your watches.", time.Minute},
	{API, GroupApp, "API", "api.pingmynest.lol: sign-in, search, and watch management.", time.Minute},
	{Worker, GroupApp, "Seat watcher", "The poller that checks watched sections and sends seat alerts.", time.Minute},
	{Database, GroupApp, "Database", "Where watches, accounts, and seat history live.", time.Minute},
	{Email, GroupApp, "Email delivery", "Sign-in links and seat alerts, sent through Resend.", 5 * time.Minute},
	{SOARPortal, GroupSOAR, "SOAR portal", "soar.usm.edu, where you register once a seat opens.", 5 * time.Minute},
	{ClassSearch, GroupSOAR, "Class Search", "USM's public class search, the source of every seat count.", 5 * time.Minute},
}

// Lookup returns the component with id.
func Lookup(id string) (Component, bool) {
	for _, c := range Components {
		if c.ID == id {
			return c, true
		}
	}
	return Component{}, false
}

// Zone is the time zone status days are counted in (USM's).
var Zone = mustZone("America/Chicago")

func mustZone(name string) *time.Location {
	loc, err := time.LoadLocation(name)
	if err != nil {
		return time.FixedZone("CST", -6*60*60)
	}
	return loc
}
