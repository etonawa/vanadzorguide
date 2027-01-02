CREATE TABLE IF NOT EXISTS outages (
  id INTEGER PRIMARY KEY, utility TEXT NOT NULL, source_id TEXT NOT NULL,
  hash TEXT NOT NULL, payload TEXT NOT NULL, fragments TEXT NOT NULL,
  start INTEGER, end INTEGER, status TEXT NOT NULL, unresolved TEXT NOT NULL,
  version TEXT NOT NULL, first_seen_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  UNIQUE(utility,source_id)
);
CREATE TABLE IF NOT EXISTS outage_streets (
  outage INTEGER REFERENCES outages(id) ON DELETE CASCADE,
  street INTEGER NOT NULL, PRIMARY KEY(outage,street)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS outage_districts (
  outage INTEGER REFERENCES outages(id) ON DELETE CASCADE,
  district TEXT NOT NULL, PRIMARY KEY(outage,district)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS matcher_state (id INTEGER PRIMARY KEY CHECK(id=1), version TEXT, config TEXT);
CREATE INDEX IF NOT EXISTS by_schedule ON outages(end,start);
DROP INDEX IF EXISTS by_end;
CREATE INDEX IF NOT EXISTS by_street ON outage_streets(street,outage);
CREATE INDEX IF NOT EXISTS by_district ON outage_districts(district,outage);
