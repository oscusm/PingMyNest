package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"
	"sync/atomic"
	"time"

	db "github.com/oscusm/PingMyNest/internal/db"
	"github.com/oscusm/PingMyNest/internal/status"
	"github.com/oscusm/PingMyNest/internal/usm"
)

// progress is when the poll loop last moved (a cycle started or finished, or
// a USM page came back). The seat-watcher probe reads it: a loop that is
// alive but stuck shows as down, not just a dead process.
var progress atomic.Int64

func touchProgress() { progress.Store(time.Now().UnixNano()) }

// Class Search results reported by poll cycles. While those keep coming, the
// active probe repeats them instead of asking USM, so USM gets no extra
// requests while anyone is watching anything.
var (
	lastPassive   atomic.Int64 // unix nanos
	passiveResult atomic.Pointer[status.Result]
)

// startStatusProbes runs every uptime probe in the background. See
// internal/status for what each component means.
func startStatusProbes(ctx context.Context, cfg config, queries *db.Queries, client *usm.Client) {
	mon := status.NewMonitor(queries)
	httpClient := &http.Client{Timeout: 15 * time.Second}
	ua := "PingMyNest-status/1.0 (+" + cfg.FrontendURL + "/status)"

	// Downtime while this process was not running (crash, stopped server).
	// Deploys restart it within seconds, well under the allowance.
	mon.BackfillGap(ctx, status.Worker, "The seat watcher was not running.", 3*time.Minute)

	stale := 3*cfg.PollInterval + time.Minute
	probes := []status.Probe{
		{Component: status.Worker, Every: time.Minute, Check: func(context.Context) status.Result {
			idle := time.Since(time.Unix(0, progress.Load()))
			if idle > stale {
				return status.Result{State: status.Down, Detail: fmt.Sprintf("Poll loop stuck for %s.", idle.Round(time.Second))}
			}
			return status.Result{State: status.Up}
		}},
		{Component: status.Database, Every: time.Minute, Check: func(ctx context.Context) status.Result {
			start := time.Now()
			_, err := queries.WatchTotals(ctx)
			latency := time.Since(start)
			if err != nil {
				return status.Result{State: status.Down, Latency: latency, Detail: status.Describe(err)}
			}
			if latency > 2*time.Second {
				return status.Result{State: status.Degraded, Latency: latency, Detail: "Slow queries."}
			}
			return status.Result{State: status.Up, Latency: latency}
		}},
		{Component: status.Website, Every: time.Minute,
			Check: status.HTTPCheck(httpClient, cfg.FrontendURL+"/", ua, 4*time.Second)},
		{Component: status.API, Every: time.Minute,
			Check: status.HTTPCheck(httpClient, cfg.StatusAPIURL, ua, 2*time.Second)},
	}
	if cfg.ResendAPIKey != "" {
		probes = append(probes, status.Probe{Component: status.Email, Every: 5 * time.Minute,
			Check: status.ResendCheck(httpClient, cfg.ResendAPIKey)})
	}
	if cfg.ProbeUSM {
		probes = append(probes,
			status.Probe{Component: status.SOARPortal, Every: 5 * time.Minute,
				Check: status.HTTPCheck(httpClient, "https://soar.usm.edu/", ua, 8*time.Second)},
			status.Probe{Component: status.ClassSearch, Every: 5 * time.Minute,
				Check: classSearchCheck(client)},
		)
	} else {
		log.Println("status: not probing USM (set STATUS_PROBE_USM=true to)")
	}

	for _, p := range probes {
		go mon.Run(ctx, p)
	}
	go func() {
		for {
			if err := queries.PruneStatus(ctx); err != nil {
				log.Println("status cleanup:", err)
			}
			time.Sleep(24 * time.Hour)
		}
	}()
}

// classSearchCheck asks USM directly only when no poll cycle has reported in
// the last five minutes (nobody is watching anything).
func classSearchCheck(client *usm.Client) func(context.Context) status.Result {
	return func(ctx context.Context) status.Result {
		if time.Since(time.Unix(0, lastPassive.Load())) < 5*time.Minute {
			if r := passiveResult.Load(); r != nil {
				return *r
			}
		}
		code, latency, err := client.Probe(ctx)
		if err != nil {
			return status.Result{State: status.Down, Latency: latency, Detail: status.Describe(err)}
		}
		return status.Classify(code, latency, 8*time.Second)
	}
}

// reportClassSearch turns one poll cycle into a Class Search result: every
// subject failing is down, some failing is degraded.
func reportClassSearch(stats cycleStats, latency time.Duration) {
	if stats.subjects == 0 {
		return // no requests to USM this cycle
	}
	r := status.Result{State: status.Up, Latency: latency}
	switch {
	case stats.errors >= stats.subjects:
		r = status.Result{State: status.Down, Latency: latency, Detail: "Every class search request failed."}
	case stats.errors > 0:
		r = status.Result{State: status.Degraded, Latency: latency,
			Detail: fmt.Sprintf("%d of %d subjects failed to load.", stats.errors, stats.subjects)}
	}
	passiveResult.Store(&r)
	lastPassive.Store(time.Now().UnixNano())
}

func boolEnv(key string, fallback bool) bool {
	switch os.Getenv(key) {
	case "true", "1", "yes":
		return true
	case "false", "0", "no":
		return false
	}
	return fallback
}
