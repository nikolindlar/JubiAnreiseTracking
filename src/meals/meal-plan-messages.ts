import type { Translator } from "../i18n/translator.js";
import { fieldLabels } from "./meal-fields.js";
import type { PlanErrorMessage, PlanNote, PlanWarning } from "./meal-plan-parser.js";

/** "Oktober" (month name in the UI locale, not the sheet's vocabulary). */
export function monthName(translator: Translator, month: number): string {
  return translator.formatDate(Temporal.PlainDate.from({ year: 2000, month, day: 1 }), {
    month: "long",
  });
}

/** "Oktober 2026" */
export function monthLabel(translator: Translator, month: Temporal.PlainYearMonth): string {
  return translator.formatDate(month.toPlainDate({ day: 1 }), { month: "long", year: "numeric" });
}

/** "Mo" from the sheet vocabulary's "mo", for quoting what the file says. */
function capitalized(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** Literal t() calls per code, so the i18n key check sees them. */
export function translatePlanError(translator: Translator, message: PlanErrorMessage): string {
  const { t } = translator;
  switch (message.code) {
    case "notExcel":
      return t("mealPlan.errors.notExcel");
    case "noPlanSheet":
      return t("mealPlan.errors.noPlanSheet");
    case "duplicateMonth":
      return t("mealPlan.errors.duplicateMonth");
    case "monthInvalid":
      return t("mealPlan.errors.monthInvalid", { value: message.value });
    case "yearInvalid":
      return t("mealPlan.errors.yearInvalid");
    case "monthUnknown":
      return t("mealPlan.errors.monthUnknown", { sheet: message.sheet });
    case "rowsMissing": {
      const labels = fieldLabels(translator);
      return t("mealPlan.errors.rowsMissing", {
        rows: message.fields
          .map((field) => t("mealPlan.quoted", { text: labels[field] }))
          .join(", "),
      });
    }
    case "dayDuplicate":
      return t("mealPlan.errors.dayDuplicate", { day: message.day, row: message.row });
    case "yearUnknown":
      return t("mealPlan.errors.yearUnknown");
    case "yearNoMatch":
      return t("mealPlan.errors.yearNoMatch", {
        month: monthName(translator, message.month),
        from: message.from,
        to: message.to,
      });
    case "weekdayMismatch":
      return t("mealPlan.errors.weekdayMismatch", {
        day: message.day,
        month: monthName(translator, message.month),
        year: message.year,
        expected: capitalized(message.expected),
        found: capitalized(message.found),
      });
    case "daysMissing":
      return t("mealPlan.errors.daysMissing", { days: message.days.join(", "), row: message.row });
    case "dayNotInMonth":
      return t("mealPlan.errors.dayNotInMonth", {
        day: message.day,
        month: monthName(translator, message.month),
        year: message.year,
      });
    case "invalidCell":
      return t("mealPlan.errors.invalidCell", {
        field: fieldLabels(translator)[message.field],
        day: message.day,
        cell: message.cell,
        value: message.value,
      });
  }
}

/** All errors of a sheet as one text, like anreise/essensplan.py's joined PlanError message. */
export function translatePlanErrors(
  translator: Translator,
  messages: readonly PlanErrorMessage[],
): string {
  return messages.map((message) => translatePlanError(translator, message)).join(" ");
}

export function translatePlanNote(translator: Translator, note: PlanNote): string {
  switch (note.code) {
    case "yearFromWeekdays":
      return translator.t("mealPlan.notes.yearFromWeekdays", { year: note.year });
    case "packsComputed":
      return translator.t("mealPlan.notes.packsComputed");
  }
}

export function translatePlanWarning(translator: Translator, warning: PlanWarning): string {
  switch (warning.code) {
    case "yearNotCurrent":
      return translator.t("mealPlan.warnings.yearNotCurrent", {
        year: warning.year,
        current: warning.current,
      });
    case "departuresOverBreakfast":
      return translator.t("mealPlan.warnings.departuresOverBreakfast", {
        day: warning.day,
        departures: warning.departures,
        breakfast: warning.breakfast,
      });
    case "cakeOverCoffee":
      return translator.t("mealPlan.warnings.cakeOverCoffee", {
        day: warning.day,
        cake: warning.cake,
        coffee: warning.coffee,
      });
  }
}
