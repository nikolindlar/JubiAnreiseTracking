/**
 * Illustrative comparisons for the dashboards, ported from anreise/vergleiche.py.
 *
 * Distances are great-circle, rounded. The reference point is Bad Hindelang's
 * town centre (~47.505 N / 10.375 E), accurate to a few km. Labels are German
 * place names: domain data entered once, not UI chrome (see seed-data.de.ts
 * for the same reasoning applied to mode labels).
 */

export interface ComparisonEntry {
  readonly label: string;
  readonly km: number;
}

/** Total distance of all commutes. */
export const DISTANCE_COMPARISONS: readonly ComparisonEntry[] = [
  { label: 'München–Jubi', km: 114 },
  { label: 'München–Berlin', km: 504 },
  { label: 'Jubi–Oslo', km: 1380 },
  { label: 'Jubi–Nordkap', km: 2753 },
  { label: 'Hamburg–New York', km: 6130 },
  { label: 'Jubi–Sydney', km: 16430 },
  { label: 'um die Erde', km: 40075 },
  { label: 'Erde–Mond', km: 384400 },
];

/** Distance covered under muscle power (on foot, bike). */
export const HUMAN_POWER_COMPARISONS: readonly ComparisonEntry[] = [
  { label: 'Jubi–Zugspitze', km: 47 },
  { label: 'München–Zugspitze', km: 91 },
  { label: 'München–Jubi', km: 114 },
  { label: 'Jubi–Venedig', km: 273 },
  { label: 'Jubi–Mont Blanc', km: 326 },
  { label: 'Jubi–Rom', km: 645 },
  { label: 'Jubi–Oslo', km: 1380 },
  { label: 'Jubi–Lissabon', km: 1853 },
  { label: 'Jubi–Nordkap', km: 2753 },
  { label: 'Jubi–Kapstadt', km: 9090 },
  { label: 'um die Erde', km: 40075 },
];

/**
 * CO2 saved, expressed as flights from Munich (one way), in g CO2e per
 * person. Approximation: distance from Munich airport × 290 g/Pkm (UBA
 * domestic flight 2024, incl. non-CO2 effects) or × 210 g/Pkm for
 * international flights (derived from the UBA Frankfurt–New York example,
 * ~2.7 t round trip).
 */
export const FLIGHT_COMPARISONS: readonly ComparisonEntry[] = [
  { label: 'München–Berlin', km: 462 * 290 },
  { label: 'München–Mallorca', km: 1216 * 210 },
  { label: 'München–Teneriffa', km: 3318 * 210 },
  { label: 'München–Dubai', km: 4564 * 210 },
  { label: 'München–New York', km: 6481 * 210 },
  { label: 'München–Bangkok', km: 8799 * 210 },
  { label: 'München–Sydney', km: 16312 * 210 },
];

export interface Comparison {
  readonly label: string;
  readonly factor: number;
}

/**
 * The largest comparison that fits into `value` at least once. If `value` is
 * smaller than the smallest comparison, that one is returned with a factor < 1.
 * null for a value of 0 or less.
 */
export function compare(value: number, entries: readonly ComparisonEntry[]): Comparison | null {
  if (value <= 0) {
    return null;
  }
  const fitting = entries.filter((entry) => entry.km <= value);
  const chosen = fitting.at(-1) ?? entries[0];
  if (!chosen) {
    return null;
  }
  return { label: chosen.label, factor: value / chosen.km };
}
