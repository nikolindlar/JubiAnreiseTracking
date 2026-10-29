import { Injectable } from "@nestjs/common";

import { DatabaseService } from "../database/database.service.js";
import { newSignupToken } from "../database/migrate.js";

/** Accepts "12,5" and "12.5" like the admin form (see common/validation/schemas.ts decimalInput). */
function parseDecimal(raw: string | undefined): number {
  const parsed = Number((raw ?? "0").trim().replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}

/** "12,5" / "1" / "12.5" / "1;5" → the distinct months 1–12 it names. */
export function closedMonths(raw: string): number[] {
  const months = new Set<number>();
  for (const part of raw.replaceAll(";", ",").split(",")) {
    const month = Number.parseInt(part, 10);
    if (month >= 1 && month <= 12) {
      months.add(month);
    }
  }
  return [...months].sort((a, b) => a - b);
}

export class SettingsRangeError extends Error {
  constructor(
    readonly field: string,
    readonly minimum: number,
    readonly maximum: number,
  ) {
    super(`${field} must be between ${minimum} and ${maximum}`);
  }
}

function clamped(field: string, value: number, minimum: number, maximum: number): number {
  if (value < minimum || value > maximum) {
    throw new SettingsRangeError(field, minimum, maximum);
  }
  return value;
}

/** Typed snapshot of the `settings` key/value store (anreise/db.py get_settings). */
export interface Settings {
  readonly mealsDaysPerYear: number;
  readonly mealsClosedMonths: number[];
  readonly mealsOrganicShare: number;
  readonly mealsVegKgPerDay: number;
  readonly mealsMixedKgPerDay: number;
  readonly mealsWeightBreakfast: number;
  readonly mealsWeightLunch: number;
  readonly mealsWeightPacks: number;
  readonly mealsWeightDinner: number;
  readonly mealsWeightSnack: number;
  readonly mealsWeightCoffee: number;
  readonly mealsWeightCake: number;
  readonly screenRotationSeconds: number;
  readonly privacyMinTripsToday: number;
  readonly kioskNotice: string;
  readonly kioskNoticeUntil: string;
  readonly pvSource: string;
  readonly pvKwp: string;
  readonly pvCo2GPerKwh: number;
  readonly pvEvKwhPer100km: number;
  readonly signupToken: string;
}

export type SettingsUpdate = Partial<Settings>;

/**
 * Typed access to the `settings` key/value store (anreise/db.py
 * get_settings/set_setting). Stored keys stay snake_case so a taken-over
 * production database is unchanged; this service is the only place that maps
 * them to a typed, camelCase object.
 */
@Injectable()
export class SettingsService {
  constructor(private readonly database: DatabaseService) {}

  private row(key: string): string | undefined {
    const row = this.database.sqlite
      .prepare("SELECT value FROM settings WHERE key = ?")
      .get(key) as { value: string } | undefined;
    return row?.value;
  }

  get(): Settings {
    return {
      mealsDaysPerYear: parseDecimal(this.row("meals_days_per_year")),
      mealsClosedMonths: closedMonths(this.row("meals_closed_months") ?? ""),
      mealsOrganicShare: parseDecimal(this.row("meals_organic_share")),
      mealsVegKgPerDay: parseDecimal(this.row("meals_veg_kg_per_day")),
      mealsMixedKgPerDay: parseDecimal(this.row("meals_mixed_kg_per_day")),
      mealsWeightBreakfast: parseDecimal(this.row("meals_weight_breakfast")),
      mealsWeightLunch: parseDecimal(this.row("meals_weight_lunch")),
      mealsWeightPacks: parseDecimal(this.row("meals_weight_packs")),
      mealsWeightDinner: parseDecimal(this.row("meals_weight_dinner")),
      mealsWeightSnack: parseDecimal(this.row("meals_weight_snack")),
      mealsWeightCoffee: parseDecimal(this.row("meals_weight_coffee")),
      mealsWeightCake: parseDecimal(this.row("meals_weight_cake")),
      screenRotationSeconds: parseDecimal(this.row("screen_rotation_seconds")),
      privacyMinTripsToday: parseDecimal(this.row("privacy_min_trips_today")),
      kioskNotice: this.row("kiosk_notice") ?? "",
      kioskNoticeUntil: this.row("kiosk_notice_until") ?? "",
      pvSource: this.row("pv_source") ?? "",
      pvKwp: this.row("pv_kwp") ?? "",
      pvCo2GPerKwh: parseDecimal(this.row("pv_co2_g_per_kwh")),
      pvEvKwhPer100km: parseDecimal(this.row("pv_ev_kwh_per_100km")),
      signupToken: this.row("signup_token") ?? "",
    };
  }

  /** Validates (throws SettingsRangeError) and persists only the given keys. */
  set(values: SettingsUpdate): void {
    const rows: [string, string][] = [];
    if (values.mealsDaysPerYear !== undefined) {
      rows.push([
        "meals_days_per_year",
        String(clamped("mealsDaysPerYear", values.mealsDaysPerYear, 0, Infinity)),
      ]);
    }
    if (values.mealsClosedMonths !== undefined) {
      rows.push(["meals_closed_months", values.mealsClosedMonths.join(",")]);
    }
    if (values.mealsOrganicShare !== undefined) {
      rows.push([
        "meals_organic_share",
        String(clamped("mealsOrganicShare", values.mealsOrganicShare, 0, 100)),
      ]);
    }
    if (values.mealsVegKgPerDay !== undefined) {
      rows.push([
        "meals_veg_kg_per_day",
        String(clamped("mealsVegKgPerDay", values.mealsVegKgPerDay, 0, Infinity)),
      ]);
    }
    if (values.mealsMixedKgPerDay !== undefined) {
      rows.push([
        "meals_mixed_kg_per_day",
        String(clamped("mealsMixedKgPerDay", values.mealsMixedKgPerDay, 0, Infinity)),
      ]);
    }
    if (values.mealsWeightBreakfast !== undefined) {
      rows.push([
        "meals_weight_breakfast",
        String(clamped("mealsWeightBreakfast", values.mealsWeightBreakfast, 0, 100)),
      ]);
    }
    if (values.mealsWeightLunch !== undefined) {
      rows.push([
        "meals_weight_lunch",
        String(clamped("mealsWeightLunch", values.mealsWeightLunch, 0, 100)),
      ]);
    }
    if (values.mealsWeightPacks !== undefined) {
      rows.push([
        "meals_weight_packs",
        String(clamped("mealsWeightPacks", values.mealsWeightPacks, 0, 100)),
      ]);
    }
    if (values.mealsWeightDinner !== undefined) {
      rows.push([
        "meals_weight_dinner",
        String(clamped("mealsWeightDinner", values.mealsWeightDinner, 0, 100)),
      ]);
    }
    if (values.mealsWeightSnack !== undefined) {
      rows.push([
        "meals_weight_snack",
        String(clamped("mealsWeightSnack", values.mealsWeightSnack, 0, 100)),
      ]);
    }
    if (values.mealsWeightCoffee !== undefined) {
      rows.push([
        "meals_weight_coffee",
        String(clamped("mealsWeightCoffee", values.mealsWeightCoffee, 0, 100)),
      ]);
    }
    if (values.mealsWeightCake !== undefined) {
      rows.push([
        "meals_weight_cake",
        String(clamped("mealsWeightCake", values.mealsWeightCake, 0, 100)),
      ]);
    }
    if (values.screenRotationSeconds !== undefined) {
      rows.push([
        "screen_rotation_seconds",
        String(clamped("screenRotationSeconds", values.screenRotationSeconds, 0, Infinity)),
      ]);
    }
    if (values.privacyMinTripsToday !== undefined) {
      rows.push([
        "privacy_min_trips_today",
        String(clamped("privacyMinTripsToday", values.privacyMinTripsToday, 0, Infinity)),
      ]);
    }
    if (values.kioskNotice !== undefined) {
      rows.push(["kiosk_notice", values.kioskNotice]);
    }
    if (values.kioskNoticeUntil !== undefined) {
      rows.push(["kiosk_notice_until", values.kioskNoticeUntil]);
    }
    if (values.pvSource !== undefined) {
      rows.push(["pv_source", values.pvSource]);
    }
    if (values.pvKwp !== undefined) {
      rows.push(["pv_kwp", values.pvKwp]);
    }
    if (values.pvCo2GPerKwh !== undefined) {
      rows.push([
        "pv_co2_g_per_kwh",
        String(clamped("pvCo2GPerKwh", values.pvCo2GPerKwh, 0, Infinity)),
      ]);
    }
    if (values.pvEvKwhPer100km !== undefined) {
      rows.push([
        "pv_ev_kwh_per_100km",
        String(clamped("pvEvKwhPer100km", values.pvEvKwhPer100km, 0, Infinity)),
      ]);
    }
    if (rows.length === 0) {
      return;
    }
    const statement = this.database.sqlite.prepare(
      "INSERT INTO settings (key, value) VALUES (?, ?)" +
        " ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    );
    const run = this.database.sqlite.transaction((entries: [string, string][]) => {
      for (const [key, value] of entries) {
        statement.run(key, value);
      }
    });
    run(rows);
  }

  /** Invalidates the current self-signup link (anreise/app.py's /verwaltung/eintragen-link) and returns the new token. */
  renewSignupToken(): string {
    const token = newSignupToken();
    this.database.sqlite
      .prepare(
        "INSERT INTO settings (key, value) VALUES ('signup_token', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(token);
    return token;
  }
}
