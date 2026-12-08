-- Admin summary groups and filters by course; roster totals group by semester.
CREATE INDEX IF NOT EXISTS idx_ratings_course ON ratings(course);
CREATE INDEX IF NOT EXISTS idx_submissions_course ON submissions(course);
CREATE INDEX IF NOT EXISTS idx_roster_sem ON roster(sem);
