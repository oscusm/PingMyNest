-- name: CreateUser :one
INSERT INTO users (email) VALUES ($1) RETURNING *;

-- name: GetUserByEmail :one
SELECT * FROM users WHERE email = $1;

-- name: VerifyUser :exec
UPDATE users SET verified = true WHERE id = $1;

-- name: CreateWatch :one
INSERT INTO watches (user_id, class_nbr) VALUES ($1, $2)
ON CONFLICT (user_id, class_nbr) DO UPDATE SET active = true
RETURNING *;

-- name: GetActiveWatchersForSection :many
SELECT
    u.id,
    u.email
FROM watches w
JOIN users u ON u.id = w.user_id
WHERE w.class_nbr = $1
  AND w.active = true
  AND u.verified = true;

-- name: UpsertSection :exec
INSERT INTO sections (class_nbr, subject, catalog_nbr, class_section, descr, term, last_enrollment_avail)
VALUES ($1, $2, $3, $4, $5, $6, $7)
ON CONFLICT (class_nbr) DO UPDATE SET last_enrollment_avail = $7, updated_at = now();

-- name: GetSectionLastAvail :one
SELECT last_enrollment_avail FROM sections WHERE class_nbr = $1;

-- name: GetDistinctWatchedSubjects :many
SELECT DISTINCT s.subject FROM sections s
JOIN watches w ON w.class_nbr = s.class_nbr
WHERE w.active = true;

-- name: DeactivateWatch :exec
UPDATE watches
SET active = false
WHERE user_id = $1
  AND class_nbr = $2;

-- name: CreateVerificationToken :exec
INSERT INTO verification_tokens (token, user_id, expires_at)
VALUES ($1, $2, $3);

-- name: GetVerificationToken :one
SELECT * FROM verification_tokens WHERE token = $1;

-- name: MarkTokenUsed :exec
UPDATE verification_tokens SET used = true WHERE token = $1;

-- name: GetSectionByClassNbr :one
SELECT * FROM sections WHERE class_nbr = $1;

-- name: GetWatchesForEmail :many
SELECT w.id, w.class_nbr, w.active, w.created_at,
       s.subject, s.catalog_nbr, s.class_section, s.descr, s.last_enrollment_avail
FROM watches w
JOIN users u ON u.id = w.user_id
JOIN sections s ON s.class_nbr = w.class_nbr
WHERE u.email = $1
ORDER BY w.created_at DESC;

-- name: DeleteWatchByUserAndClass :exec
DELETE FROM watches
WHERE user_id = (SELECT id FROM users WHERE email = $1)
  AND class_nbr = $2;

-- name: GetUserByID :one
SELECT * FROM users WHERE id = $1;
-- name: CreateRefreshToken :exec
INSERT INTO refresh_tokens (user_id, token_hash, expires_at, user_agent)
VALUES ($1, $2, $3, $4);

-- name: GetRefreshToken :one
SELECT * FROM refresh_tokens WHERE token_hash = $1;

-- name: RevokeRefreshToken :execrows
UPDATE refresh_tokens SET revoked_at = now()
WHERE id = $1 AND revoked_at IS NULL;

-- name: RevokeAllRefreshTokensForUser :exec
UPDATE refresh_tokens SET revoked_at = now()
WHERE user_id = $1 AND revoked_at IS NULL;

-- name: BumpTokenVersion :one
UPDATE users SET token_version = token_version + 1
WHERE id = $1
RETURNING token_version;

-- name: DeleteExpiredRefreshTokens :exec
DELETE FROM refresh_tokens WHERE expires_at < now() - interval '7 days';


-- name: InsertPollCycle :exec
INSERT INTO poll_cycles (started_at, duration_ms, subjects, sections_checked, usm_requests, openings, errors)
VALUES ($1, $2, $3, $4, $5, $6, $7);

-- name: InsertSeatEvent :exec
INSERT INTO seat_events (class_nbr, subject, catalog_nbr, class_section, descr, seats, watchers, notified)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8);

-- name: AddUSMTraffic :exec
INSERT INTO usm_traffic (hour, source, requests, cache_hits)
VALUES (date_trunc('hour', now()), $1, $2, $3)
ON CONFLICT (hour, source) DO UPDATE
SET requests = usm_traffic.requests + EXCLUDED.requests,
    cache_hits = usm_traffic.cache_hits + EXCLUDED.cache_hits;

-- name: RecentPollCycles :many
SELECT * FROM poll_cycles ORDER BY started_at DESC LIMIT $1;

-- name: PollCycleTotalsSince :one
SELECT count(*)::int AS cycles,
       coalesce(sum(sections_checked), 0)::bigint AS sections_checked,
       coalesce(sum(usm_requests), 0)::bigint AS usm_requests,
       coalesce(sum(errors), 0)::bigint AS errors,
       coalesce(avg(duration_ms), 0)::float8 AS avg_duration_ms
FROM poll_cycles WHERE started_at >= $1;

-- name: RecentSeatEvents :many
SELECT * FROM seat_events ORDER BY created_at DESC LIMIT $1;

-- name: SeatEventTotalsSince :one
SELECT count(*)::int AS openings, coalesce(sum(notified), 0)::bigint AS alerts
FROM seat_events WHERE created_at >= $1;

-- name: USMTrafficSince :many
SELECT hour, source, requests, cache_hits FROM usm_traffic
WHERE hour >= $1 ORDER BY hour;

-- name: PruneActivity :exec
WITH c AS (DELETE FROM poll_cycles WHERE started_at < now() - interval '30 days')
DELETE FROM usm_traffic WHERE hour < now() - interval '90 days';

-- name: WatchTotals :one
SELECT count(*) FILTER (WHERE w.active)::int AS active,
       count(*) FILTER (WHERE NOT w.active)::int AS notified,
       count(DISTINCT w.class_nbr) FILTER (WHERE w.active)::int AS sections,
       count(DISTINCT s.subject) FILTER (WHERE w.active)::int AS subjects,
       count(DISTINCT w.user_id)::int AS watchers
FROM watches w JOIN sections s ON s.class_nbr = w.class_nbr;

-- name: MostWatchedSections :many
SELECT s.class_nbr, s.subject, s.catalog_nbr, s.class_section, s.descr, s.last_enrollment_avail,
       count(*)::int AS watchers
FROM watches w JOIN sections s ON s.class_nbr = w.class_nbr
WHERE w.active
GROUP BY s.class_nbr
ORDER BY watchers DESC, s.subject, s.catalog_nbr
LIMIT $1;


-- name: PopularCourses :many
-- Courses students have watched in the last 90 days, active or already
-- alerted. A course needs at least 3 different watchers to show, so the
-- list never points at one student's watch.
SELECT s.subject, s.catalog_nbr, count(DISTINCT w.user_id)::int AS watchers
FROM watches w JOIN sections s ON s.class_nbr = w.class_nbr
WHERE w.created_at >= now() - interval '90 days'
GROUP BY s.subject, s.catalog_nbr
HAVING count(DISTINCT w.user_id) >= 3
ORDER BY watchers DESC, s.subject, s.catalog_nbr
LIMIT $1;

-- name: UserTotals :one
SELECT count(*)::int AS total,
       count(*) FILTER (WHERE verified)::int AS verified,
       count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS new_this_week
FROM users;

-- name: AdminListUsers :many
SELECT u.id, u.email, u.verified, u.created_at,
       count(w.id) FILTER (WHERE w.active)::int AS active_watches,
       count(w.id)::int AS total_watches,
       (SELECT count(*) FROM refresh_tokens r
         WHERE r.user_id = u.id AND r.revoked_at IS NULL AND r.expires_at > now())::int AS sessions
FROM users u LEFT JOIN watches w ON w.user_id = u.id
GROUP BY u.id
ORDER BY u.created_at DESC;

-- name: AdminUserSessions :many
SELECT id, user_agent, created_at, expires_at FROM refresh_tokens
WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
ORDER BY created_at DESC;

-- name: AdminUserWatches :many
SELECT w.id, w.class_nbr, w.active, w.created_at,
       s.subject, s.catalog_nbr, s.class_section, s.descr, s.last_enrollment_avail
FROM watches w JOIN sections s ON s.class_nbr = w.class_nbr
WHERE w.user_id = $1
ORDER BY w.created_at DESC;

-- name: DeleteUser :execrows
DELETE FROM users WHERE id = $1;

-- name: AdminListWatches :many
SELECT w.id, w.class_nbr, w.active, w.created_at, u.id AS user_id, u.email,
       s.subject, s.catalog_nbr, s.class_section, s.descr, s.last_enrollment_avail, s.updated_at
FROM watches w
JOIN users u ON u.id = w.user_id
JOIN sections s ON s.class_nbr = w.class_nbr
ORDER BY w.active DESC, w.created_at DESC;

-- name: SetWatchActive :execrows
UPDATE watches SET active = $2 WHERE id = $1;

-- name: DeleteWatchByID :execrows
DELETE FROM watches WHERE id = $1;

-- name: RecordStatusCheck :exec
WITH c AS (
    INSERT INTO status_checks (component, state, latency_ms, detail)
    VALUES (sqlc.arg(component), sqlc.arg(state), sqlc.narg(latency_ms), sqlc.arg(detail))
)
INSERT INTO status_daily AS d (component, day, up, degraded, down, latency_sum, latency_n)
VALUES (
    sqlc.arg(component),
    (now() AT TIME ZONE 'America/Chicago')::date,
    (sqlc.arg(state)::text = 'up')::int,
    (sqlc.arg(state)::text = 'degraded')::int,
    (sqlc.arg(state)::text = 'down')::int,
    coalesce(sqlc.narg(latency_ms)::int, 0),
    (sqlc.narg(latency_ms)::int IS NOT NULL)::int
)
ON CONFLICT (component, day) DO UPDATE
SET up = d.up + EXCLUDED.up,
    degraded = d.degraded + EXCLUDED.degraded,
    down = d.down + EXCLUDED.down,
    latency_sum = d.latency_sum + EXCLUDED.latency_sum,
    latency_n = d.latency_n + EXCLUDED.latency_n;

-- name: AddStatusDowntime :exec
INSERT INTO status_daily AS d (component, day, down)
VALUES (sqlc.arg(component), sqlc.arg(day), sqlc.arg(minutes))
ON CONFLICT (component, day) DO UPDATE SET down = d.down + EXCLUDED.down;

-- name: LastStatusCheckAt :one
SELECT max(checked_at)::timestamptz FROM status_checks WHERE component = $1;

-- name: OpenStatusIncident :exec
INSERT INTO status_incidents (component, state, started_at, detail)
VALUES (sqlc.arg(component), sqlc.arg(state), sqlc.arg(started_at), sqlc.arg(detail))
ON CONFLICT (component) WHERE resolved_at IS NULL DO UPDATE
SET state = CASE WHEN status_incidents.state = 'down' OR EXCLUDED.state = 'down' THEN 'down' ELSE 'degraded' END,
    detail = EXCLUDED.detail;

-- name: ResolveStatusIncident :exec
UPDATE status_incidents SET resolved_at = now()
WHERE component = $1 AND resolved_at IS NULL;

-- name: InsertResolvedStatusIncident :exec
INSERT INTO status_incidents (component, state, started_at, resolved_at, detail)
VALUES ($1, 'down', $2, $3, $4);

-- name: StatusDailySince :many
SELECT * FROM status_daily WHERE day >= $1 ORDER BY component, day;

-- name: LatestStatusChecks :many
SELECT DISTINCT ON (component) component, checked_at, state, latency_ms, detail
FROM status_checks
WHERE checked_at >= now() - interval '1 hour'
ORDER BY component, checked_at DESC;

-- name: StatusLatencyHourly :many
SELECT component,
       date_trunc('hour', checked_at)::timestamptz AS hour,
       avg(latency_ms)::int AS avg_ms
FROM status_checks
WHERE checked_at >= $1 AND latency_ms IS NOT NULL
GROUP BY component, date_trunc('hour', checked_at)
ORDER BY component, hour;

-- name: StatusIncidentsSince :many
SELECT * FROM status_incidents
WHERE started_at >= $1 OR resolved_at IS NULL
ORDER BY started_at DESC
LIMIT 100;

-- name: PruneStatus :exec
WITH c AS (DELETE FROM status_checks WHERE checked_at < now() - interval '7 days')
DELETE FROM status_daily WHERE day < (now() AT TIME ZONE 'America/Chicago')::date - 400;

-- ---------- campus hours ----------

-- name: ListPlaces :many
SELECT * FROM places ORDER BY sort, name;

-- name: GetPlace :one
SELECT * FROM places WHERE id = $1;

-- name: CreatePlace :one
INSERT INTO places (slug, name, category, location, source_url, sort, active)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: UpdatePlace :execrows
UPDATE places SET slug = $2, name = $3, category = $4, location = $5, source_url = $6, sort = $7, active = $8
WHERE id = $1;

-- name: DeletePlace :execrows
DELETE FROM places WHERE id = $1;

-- name: ListSchedulesBetween :many
SELECT * FROM place_schedules
WHERE ends_on >= sqlc.arg(from_day) AND starts_on <= sqlc.arg(to_day)
ORDER BY place_id, starts_on;

-- name: ListAllSchedules :many
SELECT * FROM place_schedules ORDER BY place_id, starts_on DESC;

-- name: ListScheduleHours :many
SELECT * FROM place_schedule_hours
WHERE schedule_id = ANY(sqlc.arg(schedule_ids)::int[])
ORDER BY schedule_id, weekday, opens_at;

-- name: CreateSchedule :one
INSERT INTO place_schedules (place_id, label, starts_on, ends_on)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: UpdateSchedule :execrows
UPDATE place_schedules SET label = $2, starts_on = $3, ends_on = $4 WHERE id = $1;

-- name: DeleteSchedule :execrows
DELETE FROM place_schedules WHERE id = $1;

-- name: DeleteScheduleHours :exec
DELETE FROM place_schedule_hours WHERE schedule_id = $1;

-- name: InsertScheduleHour :exec
INSERT INTO place_schedule_hours (schedule_id, weekday, opens_at, closes_at)
VALUES ($1, $2, $3, $4);

-- name: ListExceptionsBetween :many
SELECT * FROM place_exceptions
WHERE ends_on >= sqlc.arg(from_day) AND starts_on <= sqlc.arg(to_day)
ORDER BY place_id, starts_on;

-- name: ListAllExceptions :many
SELECT * FROM place_exceptions ORDER BY starts_on DESC, id DESC;

-- name: CreateException :one
INSERT INTO place_exceptions (place_id, starts_on, ends_on, closed, opens_at, closes_at, note)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: DeleteException :execrows
DELETE FROM place_exceptions WHERE id = $1;

-- name: GetHoursSubscription :one
SELECT * FROM hours_subscriptions WHERE user_id = $1;

-- name: UpsertHoursSubscription :one
INSERT INTO hours_subscriptions (user_id, place_ids, send_at, mode, by_email, by_push, active, unsubscribe_token)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
ON CONFLICT (user_id) DO UPDATE
SET place_ids = EXCLUDED.place_ids, send_at = EXCLUDED.send_at, mode = EXCLUDED.mode,
    by_email = EXCLUDED.by_email, by_push = EXCLUDED.by_push,
    active = EXCLUDED.active, updated_at = now()
RETURNING *;

-- name: DeleteHoursSubscription :exec
DELETE FROM hours_subscriptions WHERE user_id = $1;

-- name: UnsubscribeHoursByToken :execrows
UPDATE hours_subscriptions SET active = false, updated_at = now()
WHERE unsubscribe_token = $1;

-- Claims the morning emails that are due: rows whose send time has passed
-- today (within the catch-up window) and that haven't been handled today.
-- Marking them first means a crash or a second worker never double-sends.
-- name: ClaimDueHoursSubscriptions :many
UPDATE hours_subscriptions s
SET last_run_on = sqlc.arg(today)
FROM users u
WHERE u.id = s.user_id
  AND u.verified
  AND s.active
  AND cardinality(s.place_ids) > 0
  AND s.send_at <= sqlc.arg(now_clock)
  AND s.send_at >= sqlc.arg(earliest_clock)
  AND (s.last_run_on IS NULL OR s.last_run_on < sqlc.arg(today))
RETURNING s.user_id, u.email, s.place_ids, s.mode, s.by_email, s.by_push, s.unsubscribe_token;

-- name: MarkHoursEmailSent :exec
UPDATE hours_subscriptions SET last_sent_at = now() WHERE user_id = $1;

-- name: HoursSubscriptionTotals :one
SELECT count(*) FILTER (WHERE active)::int AS active,
       count(*) FILTER (WHERE active AND mode = 'daily')::int AS daily,
       count(*) FILTER (WHERE active AND mode = 'changes')::int AS changes,
       count(*) FILTER (WHERE last_sent_at >= now() - interval '1 day')::int AS sent_today
FROM hours_subscriptions;

-- name: ListHoursSources :many
SELECT * FROM hours_sources ORDER BY label;

-- name: RecordHoursSourceCheck :exec
UPDATE hours_sources
SET checked_at = now(),
    error = sqlc.arg(error),
    changed_at = CASE WHEN sqlc.arg(hash)::text <> '' AND hash <> '' AND hash <> sqlc.arg(hash)::text THEN now() ELSE changed_at END,
    hash = CASE WHEN sqlc.arg(hash)::text <> '' THEN sqlc.arg(hash)::text ELSE hash END
WHERE url = sqlc.arg(url);

-- name: MarkHoursSourceReviewed :execrows
UPDATE hours_sources SET reviewed_at = now() WHERE url = $1;

-- name: UpsertPushSubscription :exec
INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (endpoint) DO UPDATE
SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent;

-- name: DeletePushSubscription :execrows
DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2;

-- name: DeletePushSubscriptionByEndpoint :exec
DELETE FROM push_subscriptions WHERE endpoint = $1;

-- name: ListPushSubscriptions :many
SELECT * FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at;

-- name: TouchPushSubscription :exec
UPDATE push_subscriptions SET last_used_at = now() WHERE id = $1;

-- name: PushSubscriptionTotals :one
SELECT count(*)::int AS devices, count(DISTINCT user_id)::int AS users FROM push_subscriptions;

-- name: GetSiteNotice :one
SELECT * FROM site_notice WHERE id;

-- name: SaveSiteNotice :one
INSERT INTO site_notice (id, message, tone, active, updated_at)
VALUES (TRUE, $1, $2, $3, now())
ON CONFLICT (id) DO UPDATE
SET message = EXCLUDED.message, tone = EXCLUDED.tone, active = EXCLUDED.active, updated_at = now()
RETURNING *;
