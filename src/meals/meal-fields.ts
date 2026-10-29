import type { Translator } from "../i18n/translator.js";

/** The columns of the `meals` table, in display order (anreise/essensplan.py's FIELDS). */
export const MEAL_PLAN_FIELDS = [
  "arrivals",
  "departures",
  "breakfast",
  "lunch",
  "packs",
  "coffee",
  "cake",
  "dinner",
  "snack",
] as const;
export type MealPlanField = (typeof MEAL_PLAN_FIELDS)[number];

/** The fields that are meals (arrivals/departures are not). */
export const MEALS = ["breakfast", "lunch", "packs", "coffee", "cake", "dinner", "snack"] as const;
export type Meal = (typeof MEALS)[number];

/** Meals without a meat alternative: they count the same in the vegetarian and the mixed scenario. */
export const NO_MEAT_ALTERNATIVE: readonly Meal[] = ["coffee", "cake"];

/** Largest count accepted for one meal on one day, from the sheet or the correction form. */
export const MAX_MEAL_VALUE = 100_000;

export type MealPlanValues = Record<MealPlanField, number>;

export interface MealPlanDay extends MealPlanValues {
  readonly day: Temporal.PlainDate;
}

export type MealPlanSummary = MealPlanValues & { readonly meals: number };

/** Monthly totals per field plus all meals together (anreise/essensplan.py's summary). */
export function summarize(days: readonly MealPlanValues[]): MealPlanSummary {
  const sums = Object.fromEntries(
    MEAL_PLAN_FIELDS.map((field) => [field, days.reduce((sum, day) => sum + day[field], 0)]),
  ) as MealPlanValues;
  return { ...sums, meals: MEALS.reduce((sum, meal) => sum + sums[meal], 0) };
}

/** Plausibility check: departures need a breakfast, cake needs coffee. Only warnings, never errors. */
export type MealPlanWarning =
  | {
      readonly code: "departuresOverBreakfast";
      readonly day: number;
      readonly departures: number;
      readonly breakfast: number;
    }
  | {
      readonly code: "cakeOverCoffee";
      readonly day: number;
      readonly cake: number;
      readonly coffee: number;
    };

export function checkPlausibility(days: readonly MealPlanDay[]): MealPlanWarning[] {
  const warnings: MealPlanWarning[] = [];
  for (const entry of days) {
    if (entry.departures > entry.breakfast) {
      warnings.push({
        code: "departuresOverBreakfast",
        day: entry.day.day,
        departures: entry.departures,
        breakfast: entry.breakfast,
      });
    }
    if (entry.cake > entry.coffee) {
      warnings.push({
        code: "cakeOverCoffee",
        day: entry.day.day,
        cake: entry.cake,
        coffee: entry.coffee,
      });
    }
  }
  return warnings;
}

/** Translated field names, as literal t() calls so the i18n key check sees them. */
export function fieldLabels(translator: Translator): Record<MealPlanField, string> {
  const { t } = translator;
  return {
    arrivals: t("mealPlan.fields.arrivals"),
    departures: t("mealPlan.fields.departures"),
    breakfast: t("mealPlan.fields.breakfast"),
    lunch: t("mealPlan.fields.lunch"),
    packs: t("mealPlan.fields.packs"),
    coffee: t("mealPlan.fields.coffee"),
    cake: t("mealPlan.fields.cake"),
    dinner: t("mealPlan.fields.dinner"),
    snack: t("mealPlan.fields.snack"),
  };
}

/**
 * Lenient non-negative integer (anreise/essensplan.py's as_int): empty is 0,
 * "12", "12.0", "12,0" and 12 are 12; negative, fractional, too large, boolean
 * or non-numeric values are null (invalid).
 */
export function asCount(value: string | number | boolean | null): number | null {
  if (value === null || (typeof value === "string" && value.trim() === "")) {
    return 0;
  }
  if (typeof value === "boolean") {
    return null;
  }
  if (typeof value === "string") {
    const text = value.trim().replace(",", ".");
    // Python's float() syntax, not Number()'s (which also takes "0x10" or "")
    return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text) ? asCount(Number(text)) : null;
  }
  if (!Number.isFinite(value) || value < 0 || !Number.isInteger(value) || value > MAX_MEAL_VALUE) {
    return null;
  }
  return value;
}
