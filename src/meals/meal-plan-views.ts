import { z } from "zod";

import type { Translator } from "../i18n/translator.js";
import { MEAL_PLAN_FIELDS, type MealPlanSummary } from "./meal-fields.js";

/** Shared view-model pieces of the meal plan pages and the admin section. */

export const summaryView = z.strictObject({
  /** Per field, in MEAL_PLAN_FIELDS order. */
  values: z.array(z.number()),
  meals: z.number(),
});
export type SummaryView = z.output<typeof summaryView>;

export function toSummaryView(summary: MealPlanSummary): SummaryView {
  return { values: MEAL_PLAN_FIELDS.map((field) => summary[field]), meals: summary.meals };
}

/** "Mo. 5." plus whether it is a weekend day (highlighted in the tables). */
export function dayLabel(
  translator: Translator,
  day: Temporal.PlainDate,
): { label: string; weekend: boolean } {
  return {
    label: translator.t("mealPlan.dayLabel", {
      weekday: translator.formatDate(day, { weekday: "short" }),
      day: day.day,
    }),
    weekend: day.dayOfWeek >= 6,
  };
}

/** A meal_imports timestamp ("YYYY-MM-DDTHH:MM", local wall time); undefined if empty or unreadable. */
export function wallTime(raw: string): Temporal.PlainDateTime | undefined {
  if (!raw) {
    return undefined;
  }
  try {
    return Temporal.PlainDateTime.from(raw);
  } catch {
    return undefined;
  }
}

/** Short date and time for tables, "" if empty; an unreadable value is shown as stored. */
export function formatWallTime(translator: Translator, raw: string): string {
  const time = wallTime(raw);
  return time ? translator.formatDate(time, { dateStyle: "medium", timeStyle: "short" }) : raw;
}

/** The current local wall time in the format anreise/app.py's now_iso() wrote, so rollback to Flask keeps working. */
export function nowWallTime(now: Temporal.ZonedDateTime): string {
  return now.toPlainDateTime().toString({ smallestUnit: "minute" });
}
