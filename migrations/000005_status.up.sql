-- Uptime monitoring for the /status page. The worker probes each component
-- (our site, API, database, seat watcher, email provider, and USM's SOAR) and
-- records one row per check; status_daily is the per-day rollup that the
-- 90-day uptime bars read, kept long after the raw checks are pruned.

CREATE TABLE status_checks (
    id BIGSERIAL PRIMARY KEY,
    component TEXT NOT NULL,
    checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    state TEXT NOT NULL CHECK (state IN ('up', 'degraded', 'down')),
    latency_ms INT,
    detail TEXT NOT NULL DEFAULT ''
);

CREATE INDEX status_checks_component_idx ON status_checks (component, checked_at DESC);
CREATE INDEX status_checks_checked_at_idx ON status_checks (checked_at);

-- day is the calendar day in America/Chicago (USM's time zone); up/degraded/
-- down count checks, or minutes for downtime backfilled after a gap.
CREATE TABLE status_daily (
    component TEXT NOT NULL,
    day DATE NOT NULL,
    up INT NOT NULL DEFAULT 0,
    degraded INT NOT NULL DEFAULT 0,
    down INT NOT NULL DEFAULT 0,
    latency_sum BIGINT NOT NULL DEFAULT 0,
    latency_n INT NOT NULL DEFAULT 0,
    PRIMARY KEY (component, day)
);

-- Opened after consecutive failed checks, resolved on the next good one.
CREATE TABLE status_incidents (
    id BIGSERIAL PRIMARY KEY,
    component TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('degraded', 'down')),
    started_at TIMESTAMPTZ NOT NULL,
    resolved_at TIMESTAMPTZ,
    detail TEXT NOT NULL DEFAULT ''
);

CREATE INDEX status_incidents_started_at_idx ON status_incidents (started_at DESC);
-- at most one open incident per component
CREATE UNIQUE INDEX status_incidents_open_idx ON status_incidents (component) WHERE resolved_at IS NULL;
