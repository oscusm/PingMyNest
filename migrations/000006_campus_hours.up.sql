-- Campus hours: when the Payne Center and the dining spots are open, entered
-- by an admin from Campus Rec's posted schedule and Eagle Dining's site, and
-- a morning email for students who want to know.

CREATE TABLE places (
    id SERIAL PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('rec', 'dining')),
    location TEXT NOT NULL DEFAULT '',
    -- where the hours come from, linked on the page so students can check
    source_url TEXT NOT NULL DEFAULT '',
    sort INT NOT NULL DEFAULT 0,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Weekly hours over a date range: a semester, or an interim stretch inside
-- one. Where ranges overlap, the shortest one wins.
CREATE TABLE place_schedules (
    id SERIAL PRIMARY KEY,
    place_id INT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
    label TEXT NOT NULL DEFAULT '',
    starts_on DATE NOT NULL,
    ends_on DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (ends_on >= starts_on)
);

CREATE INDEX place_schedules_place_idx ON place_schedules (place_id, starts_on);

-- Opening windows of a schedule. weekday 0 = Sunday. Several rows on one day
-- are several windows (breakfast, lunch, dinner); a day with none is closed.
-- closes_at <= opens_at means closing after midnight.
CREATE TABLE place_schedule_hours (
    id SERIAL PRIMARY KEY,
    schedule_id INT NOT NULL REFERENCES place_schedules(id) ON DELETE CASCADE,
    weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6),
    opens_at TIME NOT NULL,
    closes_at TIME NOT NULL
);

CREATE INDEX place_schedule_hours_schedule_idx ON place_schedule_hours (schedule_id);

-- Days that break the pattern: holidays, breaks, game days. Either closed,
-- or open one window, every day in the range.
CREATE TABLE place_exceptions (
    id SERIAL PRIMARY KEY,
    place_id INT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
    starts_on DATE NOT NULL,
    ends_on DATE NOT NULL,
    closed BOOLEAN NOT NULL DEFAULT TRUE,
    opens_at TIME,
    closes_at TIME,
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (ends_on >= starts_on),
    CHECK (closed OR (opens_at IS NOT NULL AND closes_at IS NOT NULL))
);

CREATE INDEX place_exceptions_place_idx ON place_exceptions (place_id, starts_on);

-- One morning email per student. mode 'changes' only sends on days when a
-- chosen place keeps unusual hours; 'daily' sends every day.
CREATE TABLE hours_subscriptions (
    user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    place_ids INT[] NOT NULL DEFAULT '{}',
    send_at TIME NOT NULL DEFAULT '06:00',
    mode TEXT NOT NULL DEFAULT 'changes' CHECK (mode IN ('changes', 'daily')),
    -- delivery: email, push notification to the student's devices, or both
    by_email BOOLEAN NOT NULL DEFAULT TRUE,
    by_push BOOLEAN NOT NULL DEFAULT FALSE,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    -- the last day (Central) the worker handled this row, sent or not
    last_run_on DATE,
    last_sent_at TIMESTAMPTZ,
    -- lets the email's unsubscribe link work without signing in
    unsubscribe_token TEXT UNIQUE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Browser push subscriptions (Web Push), one per device a student allowed
-- notifications on. Used for the morning hours note and seat alerts.
CREATE TABLE push_subscriptions (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT UNIQUE NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at TIMESTAMPTZ
);

CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id);

-- Official pages the worker re-reads a few times a day; when one changes, the
-- admins get an email to update the hours here.
CREATE TABLE hours_sources (
    url TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    hash TEXT NOT NULL DEFAULT '',
    checked_at TIMESTAMPTZ,
    changed_at TIMESTAMPTZ,
    reviewed_at TIMESTAMPTZ,
    error TEXT NOT NULL DEFAULT ''
);

INSERT INTO places (slug, name, category, location, source_url, sort) VALUES
    ('payne-center', 'Payne Center', 'rec', 'Campus Recreation', 'https://www.usm.edu/campus-recreation/schedules.php', 10),
    ('climbing-wall', 'Climbing Wall', 'rec', 'Payne Center', 'https://www.usm.edu/campus-recreation/payne-center-facility-hours.php', 20),
    ('fresh-food-company', 'Fresh Food Company', 'dining', 'Thad Cochran Center', 'https://usm.mydininghub.com/en/locations', 30);

INSERT INTO hours_sources (url, label) VALUES
    ('https://www.usm.edu/campus-recreation/schedules.php', 'Campus Rec schedules'),
    ('https://www.usm.edu/campus-recreation/payne-center-facility-hours.php', 'Payne Center facility hours');
