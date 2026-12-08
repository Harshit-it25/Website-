-- roster: who may sign in. submissions: WHO has filled (no answers). ratings: WHAT was answered (no identity, no timestamp, random key).
-- submissions and ratings deliberately share no column or key.
CREATE TABLE IF NOT EXISTS roster(prn TEXT PRIMARY KEY, sem TEXT NOT NULL, salt TEXT NOT NULL, code_hash TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS submissions(prn TEXT NOT NULL, course TEXT NOT NULL, PRIMARY KEY(prn, course)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS ratings(id TEXT PRIMARY KEY, course TEXT NOT NULL, answers TEXT NOT NULL, comment TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
