import type Database from "better-sqlite3";

import type { Settings } from "../settings/settings.service.js";
import { isDemo } from "./sources.js";

/** Live values older than this count as stale (seconds). */
export const STALE_AFTER_S = 5 * 60;
/** Today's curve is averaged in slots of this length (seconds). */
export const CURVE_SLOT_S = 15 * 60;

export interface PvSums {
  readonly pvKwh: number;
  readonly importKwh: number;
  readonly exportKwh: number;
  readonly selfUseKwh: number;
  readonly loadKwh: number;
  readonly peakKw: number;
  /** Share of the generated power used in the house (Eigenverbrauchsquote). */
  readonly selfUseShare: number | null;
  /** Share of the house's consumption covered by the roof (Autarkiegrad). */
  readonly autarky: number | null;
  readonly days: number;
  readonly co2AvoidedKg: number;
}

export interface PvOverview {
  readonly configured: boolean;
  readonly demo: boolean;
  readonly date: Temporal.PlainDate;
  readonly year: number;
  readonly live: { ts: number; pvKw: number; loadKw: number | null; gridKw: number | null } | null;
  readonly lastTs: number | null;
  readonly today: PvSums;
  readonly yearTotal: PvSums & { readonly specificYield: number | null };
  /** kWh per month (index 0 = January), null for months without data. */
  readonly monthly: (number | null)[];
  readonly monthlyPrev: (number | null)[] | null;
  /** 15-minute averages of today; slots without samples are missing. */
  readonly curve: { t: number; pvKw: number; loadKw: number | null }[];
  /** Epoch seconds of local midnight today and tomorrow (a DST day is 23 or 25 hours). */
  readonly dayStart: number;
  readonly dayEnd: number;
  readonly co2GPerKwh: number;
  readonly evKwhPer100km: number;
}

export type PvSettings = Pick<Settings, "pvSource" | "pvKwp" | "pvCo2GPerKwh" | "pvEvKwhPer100km">;

interface SumsRow {
  pv: number;
  imp: number;
  exp: number;
  peak: number;
  days: number;
}

function sums(
  sqlite: Database.Database,
  from: Temporal.PlainDate,
  to: Temporal.PlainDate,
  co2GPerKwh: number,
): PvSums {
  const row = sqlite
    .prepare(
      "SELECT COALESCE(SUM(pv_wh), 0) pv, COALESCE(SUM(import_wh), 0) imp, COALESCE(SUM(export_wh), 0) exp," +
        " COALESCE(MAX(peak_w), 0) peak, COUNT(*) days FROM pv_daily WHERE day BETWEEN ? AND ?",
    )
    .get(from.toString(), to.toString()) as SumsRow;
  const selfUse = Math.max(row.pv - row.exp, 0);
  const load = selfUse + row.imp;
  return {
    pvKwh: row.pv / 1000,
    importKwh: row.imp / 1000,
    exportKwh: row.exp / 1000,
    selfUseKwh: selfUse / 1000,
    loadKwh: load / 1000,
    peakKw: row.peak / 1000,
    selfUseShare: row.pv ? selfUse / row.pv : null,
    autarky: load ? selfUse / load : null,
    days: row.days,
    co2AvoidedKg: (row.pv / 1000) * (co2GPerKwh / 1000),
  };
}

function monthly(
  sqlite: Database.Database,
  year: number,
  to: Temporal.PlainDate,
): Map<number, number> {
  const rows = sqlite
    .prepare(
      "SELECT CAST(substr(day, 6, 2) AS INTEGER) m, SUM(pv_wh) pv FROM pv_daily WHERE day BETWEEN ? AND ? GROUP BY m",
    )
    .all(`${year}-01-01`, to.toString()) as { m: number; pv: number }[];
  return new Map(rows.map((row) => [row.m, row.pv / 1000]));
}

/** "19,8" or "19.8" → 19.8; empty or invalid → 0 (pv_kwp is optional). */
function kwp(raw: string): number {
  const value = Number(raw.trim().replace(",", "."));
  return raw.trim() && Number.isFinite(value) ? Math.max(value, 0) : 0;
}

/** Dashboard data for the PV system (anreise/pv.py's overview). */
export function pvOverview(
  sqlite: Database.Database,
  today: Temporal.PlainDate,
  settings: PvSettings,
  now: Temporal.Instant,
  timeZone: string,
): PvOverview {
  const nowTs = Math.floor(now.epochMilliseconds / 1000);
  const co2GPerKwh = settings.pvCo2GPerKwh;
  const yearStart = today.with({ month: 1, day: 1 });

  const state = sqlite.prepare("SELECT ts FROM pv_state WHERE id = 1").get() as
    | { ts: number }
    | undefined;
  let live: PvOverview["live"] = null;
  if (state && nowTs - state.ts <= STALE_AFTER_S) {
    const sample = sqlite.prepare("SELECT * FROM pv_samples WHERE ts = ?").get(state.ts) as
      | { pv_w: number | null; load_w: number | null; grid_w: number | null }
      | undefined;
    if (sample) {
      live = {
        ts: state.ts,
        pvKw: (sample.pv_w ?? 0) / 1000,
        loadKw: sample.load_w === null ? null : sample.load_w / 1000,
        gridKw: sample.grid_w === null ? null : sample.grid_w / 1000,
      };
    }
  }

  const yearSums = sums(sqlite, yearStart, today, co2GPerKwh);
  const systemKwp = kwp(settings.pvKwp);
  const months = monthly(sqlite, today.year, today);
  const prevMonths = monthly(
    sqlite,
    today.year - 1,
    Temporal.PlainDate.from({ year: today.year - 1, month: 12, day: 31 }),
  );

  const dayStart = today.toZonedDateTime(timeZone).epochMilliseconds / 1000;
  const dayEnd = today.add({ days: 1 }).toZonedDateTime(timeZone).epochMilliseconds / 1000;
  const curve = (
    sqlite
      .prepare(
        // better-sqlite3 binds JS numbers as REAL; the casts keep this an integer division (slot number)
        "SELECT (ts - CAST(? AS INTEGER)) / CAST(? AS INTEGER) slot, AVG(COALESCE(pv_w, 0)) pv, AVG(load_w) load FROM pv_samples" +
          " WHERE ts >= ? AND ts < ? GROUP BY slot ORDER BY slot",
      )
      .all(dayStart, CURVE_SLOT_S, dayStart, dayEnd) as {
      slot: number;
      pv: number;
      load: number | null;
    }[]
  ).map((row) => ({
    t: dayStart + row.slot * CURVE_SLOT_S,
    pvKw: row.pv / 1000,
    loadKw: row.load === null ? null : row.load / 1000,
  }));

  const monthList = (values: Map<number, number>) =>
    Array.from({ length: 12 }, (_, i) => values.get(i + 1) ?? null);
  return {
    configured: settings.pvSource.trim() !== "",
    demo: isDemo(settings.pvSource),
    date: today,
    year: today.year,
    live,
    lastTs: state?.ts ?? null,
    today: sums(sqlite, today, today, co2GPerKwh),
    yearTotal: { ...yearSums, specificYield: systemKwp ? yearSums.pvKwh / systemKwp : null },
    monthly: monthList(months),
    monthlyPrev: prevMonths.size > 0 ? monthList(prevMonths) : null,
    curve,
    dayStart,
    dayEnd,
    co2GPerKwh,
    evKwhPer100km: settings.pvEvKwhPer100km,
  };
}
