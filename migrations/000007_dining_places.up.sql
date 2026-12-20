-- The rest of Eagle Dining's Hattiesburg locations. Hours are entered in
-- the admin Campus hours tab; until then a place shows "No hours posted".
INSERT INTO places (slug, name, category, location, source_url, sort) VALUES
    ('chick-fil-a', 'Chick-fil-A', 'dining', 'Thad Cochran Center', 'https://usm.mydininghub.com/en/locations', 40),
    ('subway', 'Subway', 'dining', 'Thad Cochran Center', 'https://usm.mydininghub.com/en/locations', 50),
    ('southern-wing-company', 'Southern Wing Company', 'dining', 'Across from Cook Library', 'https://usm.mydininghub.com/en/locations', 60),
    ('starbucks-cook-library', 'Starbucks', 'dining', 'Cook Library', 'https://usm.mydininghub.com/en/locations', 70),
    ('einstein-bros', 'Einstein Bros. Bagels', 'dining', 'International Center', 'https://usm.mydininghub.com/en/locations', 80),
    ('bento-sushi', 'Bento Sushi', 'dining', 'International Center', 'https://usm.mydininghub.com/en/locations', 90),
    ('freshens', 'Freshens', 'dining', 'Asbury Hall', 'https://usm.mydininghub.com/en/locations', 100),
    ('pod-century-park', 'P.O.D. Market', 'dining', 'Century Park', 'https://usm.mydininghub.com/en/locations', 110),
    ('pod-liberal-arts', 'P.O.D. Express', 'dining', 'Liberal Arts Building', 'https://usm.mydininghub.com/en/locations', 120),
    ('pod-scianna', 'P.O.D. Express', 'dining', 'Scianna Hall', 'https://usm.mydininghub.com/en/locations', 130)
ON CONFLICT (slug) DO NOTHING;
