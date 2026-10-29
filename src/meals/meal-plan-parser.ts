import ExcelJS from "exceljs";

import {
  asCount,
  checkPlausibility,
  MEAL_PLAN_FIELDS,
  type MealPlanDay,
  type MealPlanField,
  type MealPlanWarning,
} from "./meal-fields.js";
import { GERMAN_SHEET_VOCABULARY, type SheetVocabulary } from "./sheet-vocabulary.de.js";

/**
 * Import of the monthly housekeeping plan (Excel), ported from anreise/essensplan.py.
 *
 * Every visible sheet with a day row 1, 2, 3, … is one month:
 * - month: the "Monat:" field with the name to its right, otherwise from the
 *   sheet name (e.g. "Hauswirtschaftsplan Okt")
 * - year: the "Jahr:" field, otherwise a year in the sheet name, otherwise from
 *   the weekdays below the day row (previous, current or next year)
 * - rows found by their label in column A (see sheet-vocabulary.de.ts), not by
 *   fixed cells. Empty cells count as 0.
 *
 * Without a "Lunch" row (older template), packed lunches = breakfast − lunch.
 * Messages are codes with parameters; the UI translates them (meal-plan-messages.ts).
 */

const MAX_ROWS = 200;
const MAX_COLS = 60;
const REQUIRED_FIELDS: readonly MealPlanField[] = ["breakfast", "lunch", "dinner"];

export type CellScalar = string | number | boolean | null;

export interface Sheet {
  readonly title: string;
  /** Up to MAX_ROWS rows, each exactly MAX_COLS cells. */
  readonly rows: readonly (readonly CellScalar[])[];
}

/** Why a file or a sheet cannot be imported. */
export type PlanErrorMessage =
  | { readonly code: "notExcel" }
  | { readonly code: "noPlanSheet" }
  | { readonly code: "duplicateMonth" }
  | { readonly code: "monthInvalid"; readonly value: string }
  | { readonly code: "yearInvalid" }
  | { readonly code: "monthUnknown"; readonly sheet: string }
  | { readonly code: "rowsMissing"; readonly fields: readonly MealPlanField[] }
  | { readonly code: "dayDuplicate"; readonly day: number; readonly row: number }
  | { readonly code: "yearUnknown" }
  | {
      readonly code: "yearNoMatch";
      readonly month: number;
      readonly from: number;
      readonly to: number;
    }
  | {
      readonly code: "weekdayMismatch";
      readonly day: number;
      readonly month: number;
      readonly year: number;
      readonly expected: string;
      readonly found: string;
    }
  | { readonly code: "daysMissing"; readonly days: readonly number[]; readonly row: number }
  | {
      readonly code: "dayNotInMonth";
      readonly day: number;
      readonly month: number;
      readonly year: number;
    }
  | {
      readonly code: "invalidCell";
      readonly field: MealPlanField;
      readonly day: number;
      readonly cell: string;
      readonly value: string;
    };

/** Information about how a sheet was read (shown in the preview). */
export type PlanNote =
  | { readonly code: "yearFromWeekdays"; readonly year: number }
  | { readonly code: "packsComputed" };

export type PlanWarning =
  | { readonly code: "yearNotCurrent"; readonly year: number; readonly current: number }
  | MealPlanWarning;

export class PlanError extends Error {
  constructor(readonly messages: readonly PlanErrorMessage[]) {
    super(messages.map((message) => message.code).join(", "));
  }
}

export interface ParsedPlan {
  readonly month: Temporal.PlainYearMonth;
  readonly days: readonly MealPlanDay[];
  readonly notes: readonly PlanNote[];
  readonly warnings: readonly PlanWarning[];
}

export type SheetResult =
  | { readonly sheet: string; readonly plan: ParsedPlan }
  | { readonly sheet: string; readonly errors: readonly PlanErrorMessage[] };

/** Only for the older template without a "Lunch" row: packs are made at breakfast for everyone not eating lunch on site. */
export function lunchPacks(breakfast: number, lunch: number): number {
  return Math.max(0, breakfast - lunch);
}

/** 0 → "A", 26 → "AA" (spreadsheet column name of a 0-based index). */
export function columnName(index: number): string {
  let name = "";
  let rest = index + 1;
  while (rest > 0) {
    const remainder = (rest - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    rest = Math.floor((rest - 1) / 26);
  }
  return name;
}

function text(value: CellScalar): string {
  return value === null ? "" : String(value).trim();
}

/** The plain value of an exceljs cell, as openpyxl's read-only, data-only mode would give it. */
function plainValue(value: ExcelJS.CellValue | undefined): CellScalar {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "number" || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  // Library boundary: a date cell. openpyxl gives a datetime here, which is never a valid count either.
  if (value instanceof Date) {
    return value.toISOString();
  }
  if ("richText" in value) {
    return value.richText.map((part) => part.text).join("");
  }
  if ("error" in value) {
    return value.error;
  }
  if ("formula" in value || "sharedFormula" in value) {
    // The cached result, like openpyxl's data_only=True
    return plainValue(value.result ?? null);
  }
  if ("hyperlink" in value) {
    return value.text;
  }
  return null;
}

/** Visible sheets as plain value grids. PlanError if the file is not a readable .xlsx. */
export async function readSheets(data: Uint8Array): Promise<Sheet[]> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(data as unknown as ExcelJS.Buffer);
  } catch {
    throw new PlanError([{ code: "notExcel" }]);
  }
  const sheets: Sheet[] = [];
  for (const worksheet of workbook.worksheets) {
    if (worksheet.state !== "visible") {
      continue;
    }
    const rows: CellScalar[][] = [];
    const rowCount = Math.min(worksheet.rowCount, MAX_ROWS);
    for (let r = 1; r <= rowCount; r++) {
      const row = worksheet.getRow(r);
      rows.push(
        Array.from({ length: MAX_COLS }, (_, c) => {
          const cell = row.getCell(c + 1);
          // Merged cells: only the top-left one holds the value (openpyxl gives None for the rest)
          return cell.type === ExcelJS.ValueType.Merge ? null : plainValue(cell.value);
        }),
      );
    }
    sheets.push({ title: worksheet.name, rows });
  }
  return sheets;
}

/**
 * Reads all sheets: one result per sheet with a day row, either a plan or its
 * errors. Sheets without a day row are skipped. PlanError if the file is not
 * readable or no sheet contains a month plan.
 */
export async function parseMealPlan(
  data: Uint8Array,
  today: Temporal.PlainDate,
  vocabulary: SheetVocabulary = GERMAN_SHEET_VOCABULARY,
): Promise<SheetResult[]> {
  return parseSheets(await readSheets(data), today, vocabulary);
}

export function parseSheets(
  sheets: readonly Sheet[],
  today: Temporal.PlainDate,
  vocabulary: SheetVocabulary = GERMAN_SHEET_VOCABULARY,
): SheetResult[] {
  const results: SheetResult[] = [];
  for (const { title, rows } of sheets) {
    try {
      const plan = parseSheet(rows, title, today, vocabulary);
      if (plan) {
        results.push({ sheet: title, plan });
      }
    } catch (error) {
      if (!(error instanceof PlanError)) {
        throw error;
      }
      results.push({ sheet: title, errors: error.messages });
    }
  }
  if (results.length === 0) {
    throw new PlanError([{ code: "noPlanSheet" }]);
  }
  const months = results.flatMap((result) =>
    "plan" in result ? [result.plan.month.toString()] : [],
  );
  return results.map((result) =>
    "plan" in result && months.filter((month) => month === result.plan.month.toString()).length > 1
      ? { sheet: result.sheet, errors: [{ code: "duplicateMonth" }] }
      : result,
  );
}

function isNumber(value: CellScalar): value is number {
  return typeof value === "number";
}

function rightOf(row: readonly CellScalar[], column: number): CellScalar {
  return row.slice(column + 1).find((value) => text(value) !== "") ?? null;
}

function findDayRow(rows: readonly (readonly CellScalar[])[]): number | undefined {
  for (const [r, row] of rows.entries()) {
    for (let c = 0; c < MAX_COLS - 2; c++) {
      if (row[c] === 1 && asCount(row[c + 1] ?? null) === 2 && asCount(row[c + 2] ?? null) === 3) {
        return r;
      }
    }
  }
  return undefined;
}

function monthFromTitle(title: string, vocabulary: SheetVocabulary): number | undefined {
  for (const [word] of title.toLowerCase().matchAll(vocabulary.wordPattern)) {
    const month = vocabulary.months.get(word);
    if (month !== undefined) {
      return month;
    }
  }
  return undefined;
}

/** One sheet → its plan, or undefined if it has no day row (not a month plan). PlanError on errors. */
export function parseSheet(
  rows: readonly (readonly CellScalar[])[],
  title: string,
  today: Temporal.PlainDate,
  vocabulary: SheetVocabulary = GERMAN_SHEET_VOCABULARY,
): ParsedPlan | undefined {
  const dayRow = findDayRow(rows);
  if (dayRow === undefined) {
    return undefined;
  }
  let month: number | undefined;
  let year: number | undefined;
  const labelRows = new Map<MealPlanField, number>();
  for (const [r, row] of rows.entries()) {
    for (const [c, value] of row.entries()) {
      const label = text(value).toLowerCase().replace(/:+$/, "").trim();
      if (label === vocabulary.monthLabel && month === undefined) {
        const right = rightOf(row, c);
        const number = isNumber(right) ? asCount(right) : null;
        month =
          vocabulary.months.get(text(right).toLowerCase()) ??
          (number !== null && number >= 1 && number <= 12 ? number : undefined);
        if (month === undefined) {
          throw new PlanError([{ code: "monthInvalid", value: text(right) }]);
        }
      } else if (label === vocabulary.yearLabel && year === undefined) {
        const number = asCount(rightOf(row, c));
        if (!number || number < 2000 || number > 2100) {
          throw new PlanError([{ code: "yearInvalid" }]);
        }
        year = number;
      }
    }
    const rowLabel = text(row[0] ?? null).toLowerCase();
    const match = vocabulary.rowLabels.find(
      ([prefix, field]) => rowLabel.startsWith(prefix) && !labelRows.has(field),
    );
    if (match) {
      labelRows.set(match[1], r);
    }
  }

  month ??= monthFromTitle(title, vocabulary);
  if (month === undefined) {
    throw new PlanError([{ code: "monthUnknown", sheet: title }]);
  }
  if (year === undefined) {
    const found = /\b(20\d\d)\b/.exec(title);
    year = found ? Number(found[1]) : undefined;
  }
  const missingFields = REQUIRED_FIELDS.filter((field) => !labelRows.has(field));
  if (missingFields.length > 0) {
    throw new PlanError([{ code: "rowsMissing", fields: missingFields }]);
  }

  const dayColumns = new Map<number, number>();
  for (const [c, value] of (rows[dayRow] ?? []).entries()) {
    if (isNumber(value)) {
      const day = asCount(value);
      if (day && day >= 1 && day <= 31) {
        if (dayColumns.has(day)) {
          throw new PlanError([{ code: "dayDuplicate", day, row: dayRow + 1 }]);
        }
        dayColumns.set(day, c);
      }
    }
  }
  const weekdayRow = rows[dayRow + 1] ?? [];
  const weekdays = new Map<number, string>();
  for (const [day, c] of dayColumns) {
    const weekday = text(weekdayRow[c] ?? null)
      .toLowerCase()
      .slice(0, 2);
    if (vocabulary.weekdays.includes(weekday)) {
      weekdays.set(day, weekday);
    }
  }
  const monthNumber = month;
  const weekdayOf = (y: number, day: number): string =>
    vocabulary.weekdays[
      Temporal.PlainDate.from({ year: y, month: monthNumber, day }).dayOfWeek - 1
    ] ?? "";
  const daysIn = (y: number): number =>
    Temporal.PlainYearMonth.from({ year: y, month: monthNumber }).daysInMonth;
  const matches = (y: number): boolean =>
    [...weekdays].every(([day, weekday]) => day > daysIn(y) || weekdayOf(y, day) === weekday);

  const notes: PlanNote[] = [];
  if (year === undefined) {
    if (weekdays.size === 0) {
      throw new PlanError([{ code: "yearUnknown" }]);
    }
    // Within three consecutive years the weekday pattern of a month is unique
    const candidates = [today.year - 1, today.year, today.year + 1].filter(matches);
    const [candidate] = candidates;
    if (candidates.length !== 1 || candidate === undefined) {
      throw new PlanError([
        { code: "yearNoMatch", month, from: today.year - 1, to: today.year + 1 },
      ]);
    }
    year = candidate;
    notes.push({ code: "yearFromWeekdays", year });
  } else if (!matches(year)) {
    const y = year;
    const [day, found] = [...weekdays].find(
      ([d, weekday]) => d <= daysIn(y) && weekdayOf(y, d) !== weekday,
    ) ?? [0, ""];
    throw new PlanError([
      { code: "weekdayMismatch", day, month, year, expected: weekdayOf(y, day), found },
    ]);
  }

  const dayCount = daysIn(year);
  const errors: PlanErrorMessage[] = [];
  const missingDays = Array.from({ length: dayCount }, (_, i) => i + 1).filter(
    (day) => !dayColumns.has(day),
  );
  if (missingDays.length > 0) {
    errors.push({ code: "daysMissing", days: missingDays, row: dayRow + 1 });
  }
  const extraDays = [...dayColumns.keys()].filter((day) => day > dayCount).sort((a, b) => a - b);
  if (extraDays[0] !== undefined) {
    errors.push({ code: "dayNotInMonth", day: extraDays[0], month, year });
  }
  if (errors.length > 0) {
    throw new PlanError(errors);
  }

  const days: MealPlanDay[] = [];
  for (let day = 1; day <= dayCount; day++) {
    const c = dayColumns.get(day) ?? 0;
    const values = {} as Record<MealPlanField, number>;
    for (const field of MEAL_PLAN_FIELDS) {
      const r = labelRows.get(field);
      const raw = r === undefined ? null : (rows[r]?.[c] ?? null);
      const value = r === undefined ? 0 : asCount(raw);
      if (value === null) {
        errors.push({
          code: "invalidCell",
          field,
          day,
          cell: `${columnName(c)}${(r ?? 0) + 1}`,
          value: text(raw),
        });
      }
      values[field] = value ?? 0;
    }
    if (!labelRows.has("packs")) {
      values.packs = lunchPacks(values.breakfast, values.lunch);
    }
    days.push({ day: Temporal.PlainDate.from({ year, month, day }), ...values });
  }
  if (errors.length > 0) {
    throw new PlanError(errors);
  }

  if (!labelRows.has("packs")) {
    notes.push({ code: "packsComputed" });
  }
  const warnings: PlanWarning[] = checkPlausibility(days);
  if (year !== today.year) {
    warnings.unshift({ code: "yearNotCurrent", year, current: today.year });
  }
  return { month: Temporal.PlainYearMonth.from({ year, month }), days, notes, warnings };
}
