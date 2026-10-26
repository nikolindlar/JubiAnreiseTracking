-- Direct port of anreise/db.py SCHEMA. CREATE TABLE IF NOT EXISTS is a no-op
-- against an existing production database; columns added after this baseline
-- (is_green, is_human, self_added, ...) are added by migrate.ts, idempotently,
-- the same way db.py's init_db does it.

CREATE TABLE IF NOT EXISTS employees (
    id          INTEGER PRIMARY KEY,
    name        TEXT    NOT NULL,
    distance_km REAL    NOT NULL DEFAULT 0,
    active      INTEGER NOT NULL DEFAULT 1,
    self_added  TEXT    NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS modes (
    id         INTEGER PRIMARY KEY,
    label      TEXT    NOT NULL,
    icon       TEXT    NOT NULL DEFAULT '',
    factor_g   REAL    NOT NULL,
    source     TEXT    NOT NULL DEFAULT '',
    sort       INTEGER NOT NULL DEFAULT 0,
    active     INTEGER NOT NULL DEFAULT 1,
    is_baseline INTEGER NOT NULL DEFAULT 0,
    is_green    INTEGER NOT NULL DEFAULT 0,
    is_human    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meals (
    day        TEXT PRIMARY KEY,
    arrivals   INTEGER NOT NULL DEFAULT 0,
    departures INTEGER NOT NULL DEFAULT 0,
    breakfast  INTEGER NOT NULL DEFAULT 0,
    lunch      INTEGER NOT NULL DEFAULT 0,
    packs      INTEGER NOT NULL DEFAULT 0,
    coffee     INTEGER NOT NULL DEFAULT 0,
    cake       INTEGER NOT NULL DEFAULT 0,
    dinner     INTEGER NOT NULL DEFAULT 0,
    snack      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS meal_imports (
    month        TEXT PRIMARY KEY,
    filename     TEXT NOT NULL DEFAULT '',
    imported_at  TEXT NOT NULL,
    corrected_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS daily_totals (
    day        TEXT    NOT NULL,
    mode_id    INTEGER NOT NULL REFERENCES modes(id),
    trips      INTEGER NOT NULL DEFAULT 0,
    km         REAL    NOT NULL DEFAULT 0,
    co2_g      REAL    NOT NULL DEFAULT 0,
    baseline_g REAL    NOT NULL DEFAULT 0,
    PRIMARY KEY (day, mode_id)
);
