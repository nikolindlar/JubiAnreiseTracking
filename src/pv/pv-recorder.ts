import type Database from "better-sqlite3";

import type { PvReading } from "./sources.js";

/** Minute samples are kept this long (today's curve only needs today). */
export const SAMPLE_DAYS = 3;
/** Power is integrated only over short gaps between two polls (seconds). */
export const MAX_INTEGRATE_GAP_S = 15 * 60;

interface StateRow {
  ts: number;
  pv_w: number | null;
  grid_w: number | null;
  pv_total_wh: number | null;
  import_total_wh: number | null;
  export_total_wh: number | null;
}

/** Counter difference, null if unknown or the counter went backwards (reset → ignored). */
function delta(next: number | null, previous: number | null): number | null {
  if (next === null || previous === null) {
    return null;
  }
  const difference = next - previous;
  return difference >= 0 ? difference : null;
}

const positive = (value: number | null) => (value === null ? null : Math.max(value, 0));
const negated = (value: number | null) => (value === null ? null : Math.max(-value, 0));

/**
 * Stores one poll (anreise/pv.py's record): the sample, the day's sums and the
 * state for the next delta, in one transaction. Energy comes from counter
 * deltas where the device has counters, otherwise from the power averaged
 * between this and the previous poll (only over gaps up to MAX_INTEGRATE_GAP_S).
 * The day is the local calendar day of `at` in `timeZone`.
 */
export function recordReading(
  sqlite: Database.Database,
  reading: PvReading,
  at: Temporal.Instant,
  timeZone: string,
): void {
  const ts = Math.floor(at.epochMilliseconds / 1000);
  const day = at.toZonedDateTimeISO(timeZone).toPlainDate().toString();
  sqlite.transaction(() => {
    const previous = sqlite.prepare("SELECT * FROM pv_state WHERE id = 1").get() as
      | StateRow
      | undefined;
    let pvWh = 0;
    let importWh = 0;
    let exportWh = 0;
    if (previous && ts > previous.ts) {
      const seconds = ts - previous.ts;
      const integrate = seconds <= MAX_INTEGRATE_GAP_S;
      const energy = (
        counterNow: number | null,
        counterBefore: number | null,
        powerNow: number | null,
        powerBefore: number | null,
      ) => {
        const fromCounter = delta(counterNow, counterBefore);
        if (fromCounter !== null) {
          return fromCounter;
        }
        if (integrate && powerNow !== null && powerBefore !== null) {
          return (Math.max(0, (powerNow + powerBefore) / 2) * seconds) / 3600;
        }
        return 0;
      };
      pvWh = energy(reading.pvTotalWh, previous.pv_total_wh, reading.pvW, previous.pv_w);
      importWh = energy(
        reading.importTotalWh,
        previous.import_total_wh,
        positive(reading.gridW),
        positive(previous.grid_w),
      );
      exportWh = energy(
        reading.exportTotalWh,
        previous.export_total_wh,
        negated(reading.gridW),
        negated(previous.grid_w),
      );
    }

    sqlite
      .prepare(
        "INSERT INTO pv_daily (day, pv_wh, import_wh, export_wh, peak_w) VALUES (?, ?, ?, ?, ?)" +
          " ON CONFLICT(day) DO UPDATE SET pv_wh = pv_wh + excluded.pv_wh," +
          " import_wh = import_wh + excluded.import_wh, export_wh = export_wh + excluded.export_wh," +
          " peak_w = MAX(peak_w, excluded.peak_w)",
      )
      .run(day, pvWh, importWh, exportWh, reading.pvW);
    sqlite
      .prepare("INSERT OR REPLACE INTO pv_samples (ts, pv_w, load_w, grid_w) VALUES (?, ?, ?, ?)")
      .run(ts, reading.pvW, reading.loadW, reading.gridW);
    sqlite
      .prepare(
        "INSERT OR REPLACE INTO pv_state (id, ts, pv_w, grid_w, pv_total_wh, import_total_wh, export_total_wh)" +
          " VALUES (1, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        ts,
        reading.pvW,
        reading.gridW,
        reading.pvTotalWh,
        reading.importTotalWh,
        reading.exportTotalWh,
      );
    sqlite.prepare("DELETE FROM pv_samples WHERE ts < ?").run(ts - SAMPLE_DAYS * 86400);
  })();
}

/** Epoch seconds of the last stored poll, if any. */
export function lastPollTs(sqlite: Database.Database): number | null {
  const row = sqlite.prepare("SELECT ts FROM pv_state WHERE id = 1").get() as
    | { ts: number | null }
    | undefined;
  return row?.ts ?? null;
}
