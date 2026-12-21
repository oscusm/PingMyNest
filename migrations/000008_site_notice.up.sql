-- One message shown across the top of the site, edited in /admin?tab=notice.
-- The id column only allows a single row.
CREATE TABLE site_notice (
    id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
    message TEXT NOT NULL DEFAULT '',
    tone TEXT NOT NULL DEFAULT 'info' CHECK (tone IN ('info', 'warning', 'outage')),
    active BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO site_notice (message, tone, active) VALUES (
    'USM''s public class search is down, so search and seat alerts are paused. Your watches are saved, and alerts will resume when it''s back.',
    'outage',
    TRUE
);
