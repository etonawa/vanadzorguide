CREATE TABLE IF NOT EXISTS notices(
  id TEXT PRIMARY KEY, utility TEXT NOT NULL, start INTEGER, end INTEGER,
  status TEXT NOT NULL, payload TEXT NOT NULL, streets TEXT NOT NULL,
  zones TEXT NOT NULL, unresolved TEXT NOT NULL, updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS active ON notices(status,start,end);
CREATE INDEX IF NOT EXISTS by_start ON notices(utility,start);
CREATE TABLE IF NOT EXISTS sources(
  name TEXT PRIMARY KEY, checked INTEGER NOT NULL, ok INTEGER,
  problem TEXT, failures INTEGER NOT NULL, state TEXT NOT NULL
);
