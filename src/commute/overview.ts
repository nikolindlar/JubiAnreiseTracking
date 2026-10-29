import type Database from "better-sqlite3";

/**
 * Commute dashboard aggregates, ported from anreise/db.py (totals, overview,
 * records, monthly, daily_rows, baseline_factor). Plain functions over the
 * raw SQLite connection: these are read-heavy aggregate queries, same shape
 * as the Python original, so a close port stays easy to compare against it.
 */

export const RECORD_MIN_TRIPS = 5;

export interface Totals {
  readonly trips: number;
  readonly km: number;
  readonly co2G: number;
  readonly baselineG: number;
}

function totalsRow(sqlite: Database.Database, dayFrom: string, dayTo: string): Totals {
  const row = sqlite
    .prepare(
      `SELECT COALESCE(SUM(trips), 0) AS trips, COALESCE(SUM(km), 0) AS km,
              COALESCE(SUM(co2_g), 0) AS co2G, COALESCE(SUM(baseline_g), 0) AS baselineG
       FROM daily_totals WHERE day BETWEEN ? AND ?`,
    )
    .get(dayFrom, dayTo) as { trips: number; km: number; co2G: number; baselineG: number };
  return row;
}

export function totals(sqlite: Database.Database, dayFrom: string, dayTo: string): Totals {
  return totalsRow(sqlite, dayFrom, dayTo);
}

export interface DailyRow {
  readonly day: string;
  readonly mode: string;
  readonly trips: number;
  readonly km: number;
  readonly co2G: number;
  readonly baselineG: number;
}

/** Every (day, mode) row, for the admin CSV export - never filtered by the privacy threshold (admin-only). */
export function dailyRows(sqlite: Database.Database): DailyRow[] {
  return sqlite
    .prepare(
      `SELECT d.day AS day, m.label AS mode, d.trips AS trips, d.km AS km, d.co2_g AS co2G, d.baseline_g AS baselineG
       FROM daily_totals d JOIN modes m ON m.id = d.mode_id
       ORDER BY d.day, m.sort`,
    )
    .all() as DailyRow[];
}

export function baselineFactor(sqlite: Database.Database): number {
  const row = sqlite
    .prepare("SELECT factor_g AS factorG FROM modes WHERE is_baseline = 1 LIMIT 1")
    .get() as { factorG: number } | undefined;
  return row?.factorG ?? 0;
}

export interface EnrichedTotals extends Totals {
  readonly avgGPerKm: number | null;
  readonly savedG: number;
}

function enrich(t: Totals): EnrichedTotals {
  return {
    ...t,
    avgGPerKm: t.km ? t.co2G / t.km : null,
    savedG: t.baselineG - t.co2G,
  };
}

export interface ByMode {
  readonly label: string;
  readonly icon: string;
  readonly isGreen: boolean;
  readonly isHuman: boolean;
  readonly trips: number;
  readonly km: number;
}

export interface BestDay {
  readonly day: string;
  readonly share: number;
}

export interface Records {
  readonly bestDay: BestDay | null;
  readonly longestStreak: number;
  readonly minTrips: number;
  readonly daysCounted: number;
}

/**
 * Best day (climate-friendly share) and longest streak of consecutive
 * recorded days with at least `threshold` climate-friendly. Only days with at
 * least `minTrips` arrivals count; days without enough data (e.g. weekends)
 * do not break the streak.
 */
export function records(
  sqlite: Database.Database,
  dayFrom: string,
  dayTo: string,
  minTrips = RECORD_MIN_TRIPS,
  threshold = 0.5,
): Records {
  const days = sqlite
    .prepare(
      `SELECT d.day AS day, SUM(d.trips) AS trips,
              SUM(CASE WHEN m.is_green = 1 THEN d.trips ELSE 0 END) AS green
       FROM daily_totals d JOIN modes m ON m.id = d.mode_id
       WHERE d.day BETWEEN ? AND ?
       GROUP BY d.day HAVING SUM(d.trips) >= ?
       ORDER BY d.day`,
    )
    .all(dayFrom, dayTo, minTrips) as { day: string; trips: number; green: number }[];

  let best: BestDay | null = null;
  let streak = 0;
  let longest = 0;
  for (const row of days) {
    const share = row.green / row.trips;
    if (best === null || share > best.share) {
      best = { day: row.day, share };
    }
    streak = share >= threshold ? streak + 1 : 0;
    longest = Math.max(longest, streak);
  }
  return { bestDay: best, longestStreak: longest, minTrips, daysCounted: days.length };
}

export interface MonthlyAverage {
  readonly month: number;
  readonly avgGPerKm: number | null;
}

/** Average g CO2/km per month of the year up to and including dayTo (null without data). */
export function monthly(sqlite: Database.Database, year: number, dayTo: string): MonthlyAverage[] {
  const rows = sqlite
    .prepare(
      `SELECT CAST(substr(day, 6, 2) AS INTEGER) AS m, SUM(km) AS km, SUM(co2_g) AS co2G
       FROM daily_totals WHERE day BETWEEN ? AND ? GROUP BY m`,
    )
    .all(`${year}-01-01`, dayTo) as { m: number; km: number; co2G: number }[];
  const byMonth = new Map(rows.map((row) => [row.m, row]));
  return Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const row = byMonth.get(month);
    return { month, avgGPerKm: row && row.km ? row.co2G / row.km : null };
  });
}

export interface Overview {
  readonly date: string;
  readonly year: number;
  readonly minTripsToday: number;
  readonly monthly: MonthlyAverage[];
  readonly prevYear: {
    readonly year: number;
    readonly avgGPerKm: number | null;
    readonly trips: number;
  };
  readonly today: EnrichedTotals & { readonly hidden: boolean };
  readonly yearTotal: EnrichedTotals & { readonly greenShare: number | null };
  readonly staff: number;
  readonly byMode: readonly ByMode[];
  readonly humanKm: number;
  readonly records: Records;
  readonly baselineFactorG: number;
}

/**
 * All figures for the commute dashboard (today and the running year).
 *
 * Privacy: as long as fewer than `minTripsToday` arrivals are recorded today,
 * today's values flow into nothing (not even year totals, shares, trend or
 * records). Otherwise, the change in the year totals could reveal the first
 * people of the day.
 */
export function overview(
  sqlite: Database.Database,
  today: Temporal.PlainDate,
  minTripsToday = 0,
): Overview {
  const yearStart = today.with({ month: 1, day: 1 }).toString();
  const todayIso = today.toString();
  const todayTrips = totalsRow(sqlite, todayIso, todayIso).trips;
  const todayHidden = todayTrips < minTripsToday;
  const day = (todayHidden ? today.subtract({ days: 1 }) : today).toString();

  const todayTotals = enrich(
    todayHidden ? { trips: 0, km: 0, co2G: 0, baselineG: 0 } : totalsRow(sqlite, day, day),
  );
  const yearTotalsBase = enrich(totalsRow(sqlite, yearStart, day));

  const byMode = sqlite
    .prepare(
      `SELECT m.label AS label, m.icon AS icon, m.is_green AS isGreen, m.is_human AS isHuman,
              COALESCE(SUM(d.trips), 0) AS trips, COALESCE(SUM(d.km), 0) AS km
       FROM modes m LEFT JOIN daily_totals d
         ON d.mode_id = m.id AND d.day BETWEEN ? AND ?
       GROUP BY m.id
       HAVING m.active = 1 OR trips > 0
       ORDER BY m.sort`,
    )
    .all(yearStart, day) as {
    label: string;
    icon: string;
    isGreen: number;
    isHuman: number;
    trips: number;
    km: number;
  }[];
  const byModeOut: ByMode[] = byMode.map((m) => ({
    label: m.label,
    icon: m.icon,
    isGreen: m.isGreen === 1,
    isHuman: m.isHuman === 1,
    trips: m.trips,
    km: m.km,
  }));
  const yearTrips = byModeOut.reduce((sum, m) => sum + m.trips, 0);
  const greenTrips = byModeOut.reduce((sum, m) => sum + (m.isGreen ? m.trips : 0), 0);
  const humanKm = byModeOut.reduce((sum, m) => sum + (m.isHuman ? m.km : 0), 0);

  const staff = (
    sqlite
      .prepare("SELECT COUNT(*) AS n FROM employees WHERE active = 1 AND distance_km > 0")
      .get() as {
      n: number;
    }
  ).n;

  const prevYear = totalsRow(sqlite, `${today.year - 1}-01-01`, `${today.year - 1}-12-31`);

  return {
    date: todayIso,
    year: today.year,
    minTripsToday,
    monthly: monthly(sqlite, today.year, day),
    prevYear: {
      year: today.year - 1,
      avgGPerKm: prevYear.km ? prevYear.co2G / prevYear.km : null,
      trips: prevYear.trips,
    },
    today: { ...todayTotals, hidden: todayHidden },
    yearTotal: { ...yearTotalsBase, greenShare: yearTrips ? greenTrips / yearTrips : null },
    staff,
    byMode: byModeOut,
    humanKm,
    records: records(sqlite, yearStart, day),
    baselineFactorG: baselineFactor(sqlite),
  };
}
