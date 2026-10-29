-- PV system (anreise/pv.py's SCHEMA, unchanged, so a Flask database is taken over
-- as is). Daily sums are computed locally from counter deltas, or by integrating
-- the power where the inverter has no meter counters (src/pv/pv-recorder.ts).

CREATE TABLE IF NOT EXISTS pv_daily (
    day        TEXT PRIMARY KEY,           -- YYYY-MM-DD, local day (ANREISE_TIMEZONE)
    pv_wh      REAL NOT NULL DEFAULT 0,    -- generation
    import_wh  REAL NOT NULL DEFAULT 0,    -- from the grid
    export_wh  REAL NOT NULL DEFAULT 0,    -- into the grid
    peak_w     REAL NOT NULL DEFAULT 0     -- highest PV power
);

-- One sample per poll, kept for SAMPLE_DAYS (today's curve on the dashboard)
CREATE TABLE IF NOT EXISTS pv_samples (
    ts      INTEGER PRIMARY KEY,           -- epoch seconds
    pv_w    REAL,
    load_w  REAL,
    grid_w  REAL                           -- + from the grid, - into the grid
);

-- The last poll, so counting continues after a restart
CREATE TABLE IF NOT EXISTS pv_state (
    id               INTEGER PRIMARY KEY CHECK (id = 1),
    ts               INTEGER,
    pv_w             REAL,
    grid_w           REAL,
    pv_total_wh      REAL,
    import_total_wh  REAL,
    export_total_wh  REAL
);
