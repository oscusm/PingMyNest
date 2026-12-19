-- Payne Center hours from Campus Rec's Fall 2026 flyer.
-- Load once on the server after the campus-hours migration has run:
--
--   docker compose exec -T postgres psql -U pingmynest -d pingmynest -v ON_ERROR_STOP=1 < payne-center-2026.sql
--
-- Safe to run again: it first removes what an earlier run added, so you never
-- get duplicates. Everything happens in one transaction: if any line fails,
-- nothing changes.
--
-- The regular schedule runs through Dec 22 (the flyer says Dec 10) so that
-- Holiday Break, Dec 11-22, sits inside it and counts as unusual hours,
-- which is what triggers the morning alerts. Game days with TBD hours
-- (Oct 17, Oct 24, Nov 5, Nov 21) are left out.

BEGIN;

-- clear an earlier run of this file
DELETE FROM place_schedules
WHERE place_id = (SELECT id FROM places WHERE slug = 'payne-center')
  AND label IN ('Fall 2026', 'Holiday Break');
DELETE FROM place_exceptions
WHERE place_id = (SELECT id FROM places WHERE slug = 'payne-center')
  AND note IN ('Labor Day Break', 'Labor Day Break · game day vs. Alcorn State', 'Labor Day',
               'Game day vs. UConn', 'Fall Break', 'Thanksgiving Break', 'Thanksgiving', 'Winter Break');

-- weekly schedules; weekday 0 = Sunday
WITH s AS (
    INSERT INTO place_schedules (place_id, label, starts_on, ends_on)
    SELECT id, 'Fall 2026', DATE '2026-08-23', DATE '2026-12-22' FROM places WHERE slug = 'payne-center'
    RETURNING id
)
INSERT INTO place_schedule_hours (schedule_id, weekday, opens_at, closes_at)
SELECT s.id, h.weekday, h.opens_at::time, h.closes_at::time
FROM s, (VALUES
    (0, '14:00', '22:30'),  -- Sun 2 PM - 10:30 PM
    (1, '06:00', '22:30'),  -- Mon-Thu 6 AM - 10:30 PM
    (2, '06:00', '22:30'),
    (3, '06:00', '22:30'),
    (4, '06:00', '22:30'),
    (5, '06:00', '20:00'),  -- Fri 6 AM - 8 PM
    (6, '09:00', '18:00')   -- Sat 9 AM - 6 PM
) AS h(weekday, opens_at, closes_at);

WITH s AS (
    INSERT INTO place_schedules (place_id, label, starts_on, ends_on)
    SELECT id, 'Holiday Break', DATE '2026-12-11', DATE '2026-12-22' FROM places WHERE slug = 'payne-center'
    RETURNING id
)
INSERT INTO place_schedule_hours (schedule_id, weekday, opens_at, closes_at)
SELECT s.id, h.weekday, h.opens_at::time, h.closes_at::time
FROM s, (VALUES
    (0, '14:00', '18:00'),  -- Sat-Sun 2 PM - 6 PM
    (1, '06:00', '20:00'),  -- Mon-Thu 6 AM - 8 PM
    (2, '06:00', '20:00'),
    (3, '06:00', '20:00'),
    (4, '06:00', '20:00'),
    (5, '06:00', '18:00'),  -- Fri 6 AM - 6 PM
    (6, '14:00', '18:00')
) AS h(weekday, opens_at, closes_at);

-- breaks, holidays and game days
INSERT INTO place_exceptions (place_id, starts_on, ends_on, closed, opens_at, closes_at, note)
SELECT p.id, e.starts_on::date, e.ends_on::date, e.closed, e.opens_at::time, e.closes_at::time, e.note
FROM places p, (VALUES
    ('2026-09-04', '2026-09-04', false, '06:00', '18:00', 'Labor Day Break'),
    ('2026-09-05', '2026-09-05', false, '09:00', '13:00', 'Labor Day Break · game day vs. Alcorn State'),
    ('2026-09-06', '2026-09-06', false, '14:00', '18:00', 'Labor Day Break'),
    ('2026-09-07', '2026-09-07', true,  NULL,    NULL,    'Labor Day'),
    ('2026-09-19', '2026-09-19', false, '09:00', '15:00', 'Game day vs. UConn'),
    ('2026-10-08', '2026-10-08', false, '06:00', '20:00', 'Fall Break'),
    ('2026-10-09', '2026-10-09', false, '06:00', '18:00', 'Fall Break'),
    ('2026-10-10', '2026-10-11', false, '14:00', '18:00', 'Fall Break'),
    ('2026-11-24', '2026-11-24', false, '06:00', '20:00', 'Thanksgiving Break'),
    ('2026-11-25', '2026-11-25', false, '06:00', '18:00', 'Thanksgiving Break'),
    ('2026-11-26', '2026-11-27', true,  NULL,    NULL,    'Thanksgiving'),
    ('2026-11-28', '2026-11-29', false, '14:00', '18:00', 'Thanksgiving Break'),
    ('2026-12-23', '2027-01-01', true,  NULL,    NULL,    'Winter Break')
) AS e(starts_on, ends_on, closed, opens_at, closes_at, note)
WHERE p.slug = 'payne-center';

-- what was loaded
SELECT label, starts_on, ends_on FROM place_schedules
WHERE place_id = (SELECT id FROM places WHERE slug = 'payne-center') ORDER BY starts_on;
SELECT count(*) AS breaks_and_closures FROM place_exceptions
WHERE place_id = (SELECT id FROM places WHERE slug = 'payne-center');

COMMIT;
