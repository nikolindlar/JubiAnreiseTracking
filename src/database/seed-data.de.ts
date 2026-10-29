/**
 * First-start seed data, ported from anreise/db.py. Mode labels and sources
 * are domain data entered once at setup, not UI chrome from i18n: after the
 * first start they become ordinary user data, edited in the admin UI.
 *
 * Emission factors in g CO2 equivalent per passenger-kilometre. Source unless
 * noted otherwise: Umweltbundesamt, TREMOD 6.71B (10/2025), reference year
 * 2024, including upstream chain (energy carrier provision).
 *
 * Icons are Bootstrap Icons names (https://icons.getbootstrap.com), several separated by spaces.
 */

export interface SeedMode {
  readonly label: string;
  readonly icon: string;
  readonly factorG: number;
  readonly source: string;
  readonly isBaseline: boolean;
}

export const DEFAULT_MODES: readonly SeedMode[] = [
  {
    label: "zu Fuß",
    icon: "person-walking",
    factorG: 0,
    source: "Keine direkten Emissionen",
    isBaseline: false,
  },
  {
    label: "Fahrrad/E-Bike",
    icon: "bicycle",
    factorG: 0,
    source: "Keine direkten Emissionen (E-Bike-Strom vernachlässigt)",
    isBaseline: false,
  },
  {
    label: "Bus",
    icon: "bus-front",
    factorG: 90,
    source: "UBA Linienbus Nahverkehr",
    isBaseline: false,
  },
  {
    label: "Bus + Bahn",
    icon: "bus-front train-front",
    factorG: 67,
    source: "Annahme je halbe Strecke: UBA Linienbus Nahverkehr 90 und Eisenbahn Nahverkehr 44",
    isBaseline: false,
  },
  {
    label: "Auto (Verbrenner)",
    icon: "car-front",
    factorG: 230,
    source: "Alleinfahrt, abgeleitet: UBA Pkw 164 g/Pkm × 1,4 Pers./Pkw",
    isBaseline: true,
  },
  {
    label: "E-Auto",
    icon: "ev-front",
    factorG: 98,
    source: "Alleinfahrt, abgeleitet: UBA Elektro-Pkw 70 g/Pkm × 1,4 Pers./Pkw",
    isBaseline: false,
  },
  {
    label: "Fahrgemeinschaft Auto",
    icon: "car-front people",
    factorG: 115,
    source: "Abgeleitet: Alleinfahrt 230 ÷ 2 Pers.",
    isBaseline: false,
  },
  {
    label: "Fahrgemeinschaft E-Auto",
    icon: "ev-front people",
    factorG: 49,
    source: "Abgeleitet: Alleinfahrt 98 ÷ 2 Pers.",
    isBaseline: false,
  },
  {
    label: "Motorrad/Roller",
    icon: "scooter",
    factorG: 140,
    source:
      "Abgeleitet: UK DESNZ 2024 Motorrad Ø 114 g/km direkt + ca. 25 % Vorkette (Schätzung), 1 Person",
    isBaseline: false,
  },
];

/** Default climate-friendly / human-powered flags, applied once by label. */
export const DEFAULT_MODE_FLAGS: ReadonlyMap<string, { isGreen: boolean; isHuman: boolean }> =
  new Map([
    ["zu Fuß", { isGreen: true, isHuman: true }],
    ["Fahrrad/E-Bike", { isGreen: true, isHuman: true }],
    ["Bus", { isGreen: true, isHuman: false }],
    ["Bus + Bahn", { isGreen: true, isHuman: false }],
  ]);

/**
 * Default settings (admin → settings), as stored string values. Keys stay
 * exactly as the Flask app wrote them (snake_case) so a taken-over production
 * database is unchanged; SettingsService maps them to a typed, camelCase,
 * Zod-validated object.
 */
export const DEFAULT_SETTINGS: Readonly<Record<string, string>> = {
  meals_days_per_year: "20000",
  meals_closed_months: "12",
  meals_organic_share: "50",
  meals_veg_kg_per_day: "3.81",
  meals_mixed_kg_per_day: "5.63",
  meals_weight_breakfast: "25",
  meals_weight_lunch: "40",
  meals_weight_packs: "40",
  meals_weight_dinner: "35",
  meals_weight_snack: "25",
  meals_weight_coffee: "3",
  meals_weight_cake: "8",
  screen_rotation_seconds: "30",
  privacy_min_trips_today: "3",
  kiosk_notice: "",
  kiosk_notice_until: "",
  pv_source: "",
  pv_kwp: "",
  pv_co2_g_per_kwh: "344",
  pv_ev_kwh_per_100km: "18",
};

/** Round-trip distance (there + back) in km. */
export const DEFAULT_EMPLOYEES: ReadonlyArray<{ name: string; distanceKm: number }> = [
  { name: "Niko", distanceKm: 18 },
  { name: "Angela", distanceKm: 74 },
  { name: "Marlene", distanceKm: 34 },
];
