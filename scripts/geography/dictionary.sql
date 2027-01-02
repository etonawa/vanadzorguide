CREATE TABLE street_patterns (label TEXT PRIMARY KEY, pattern TEXT NOT NULL);
CREATE TABLE aliases (
  kind TEXT NOT NULL CHECK(kind IN ('osm','notice')),
  original TEXT NOT NULL, alias TEXT NOT NULL,
  PRIMARY KEY(kind,original,alias)
);
CREATE TABLE branches (parent TEXT NOT NULL, branch TEXT PRIMARY KEY, ru TEXT NOT NULL);
CREATE TABLE additional_streets (name TEXT PRIMARY KEY, ru TEXT NOT NULL, zone TEXT, inferred INTEGER NOT NULL);
CREATE TABLE excluded_addresses (osm TEXT PRIMARY KEY);
CREATE TABLE excluded_highways (name TEXT PRIMARY KEY);
CREATE TABLE excluded_locations (name TEXT PRIMARY KEY, pattern TEXT);
CREATE TABLE excluded_names (location TEXT NOT NULL REFERENCES excluded_locations(name), alias TEXT PRIMARY KEY);
CREATE TABLE district_patterns (pattern TEXT PRIMARY KEY, zone TEXT, target TEXT, search TEXT, CHECK(coalesce(zone,target) IS NOT NULL));
CREATE TABLE direct_districts (pattern TEXT PRIMARY KEY, zone TEXT NOT NULL);
CREATE TABLE landmarks (pattern TEXT PRIMARY KEY, street_id TEXT NOT NULL, note TEXT NOT NULL);
CREATE TABLE notice_reviews (
  id TEXT PRIMARY KEY, decision TEXT NOT NULL CHECK(decision IN ('exclude','skip','note','village')), note TEXT,
  CHECK(decision!='exclude' OR note IS NOT NULL)
);
CREATE TABLE ignored_fragments (id TEXT NOT NULL, fragment TEXT NOT NULL, PRIMARY KEY(id,fragment));
CREATE TABLE notice_districts (id TEXT NOT NULL, term TEXT NOT NULL, zone TEXT NOT NULL, search TEXT, PRIMARY KEY(id,term));
CREATE TABLE extra_excerpts (id TEXT PRIMARY KEY, pattern TEXT NOT NULL);

-- Editor input includes historical keys for branches folded into parent streets.
CREATE TABLE editor_state (id INTEGER PRIMARY KEY CHECK(id=1), metadata TEXT NOT NULL CHECK(json_valid(metadata)));
CREATE TABLE street_edits (street_id TEXT PRIMARY KEY, patch TEXT NOT NULL CHECK(json_valid(patch)));
CREATE TABLE neighborhoods (name TEXT PRIMARY KEY, position INTEGER UNIQUE, feature TEXT CHECK(json_valid(feature)));
-- Derived catalog. Matching rules and edits live independently of this projection.
CREATE TABLE streets (id TEXT PRIMARY KEY, village TEXT, original TEXT NOT NULL, name TEXT NOT NULL, ru TEXT NOT NULL, reviewed INTEGER NOT NULL);
CREATE TABLE street_neighborhoods (
  street_id TEXT REFERENCES streets(id), neighborhood TEXT REFERENCES neighborhoods(name),
  PRIMARY KEY(street_id,neighborhood)
);
