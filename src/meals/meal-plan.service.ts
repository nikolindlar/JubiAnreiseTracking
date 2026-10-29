import { Injectable } from "@nestjs/common";

import { DatabaseService } from "../database/database.service.js";
import { MEAL_PLAN_FIELDS, type MealPlanDay, type MealPlanValues } from "./meal-fields.js";

export interface MealImport {
  readonly month: Temporal.PlainYearMonth;
  readonly filename: string;
  /** Local wall time "YYYY-MM-DDTHH:MM", the format anreise/app.py's now_iso() writes. */
  readonly importedAt: string;
  /** Last manual correction in the same format, "" = never corrected. */
  readonly correctedAt: string;
}

interface MealImportRow {
  month: string;
  filename: string;
  imported_at: string;
  corrected_at: string;
}

type MealRow = { day: string } & MealPlanValues;

const COLUMNS = MEAL_PLAN_FIELDS.join(", ");
const PLACEHOLDERS = MEAL_PLAN_FIELDS.map(() => "?").join(", ");

function toImport(row: MealImportRow): MealImport {
  return {
    month: Temporal.PlainYearMonth.from(row.month),
    filename: row.filename,
    importedAt: row.imported_at,
    correctedAt: row.corrected_at,
  };
}

function values(day: MealPlanDay): number[] {
  return MEAL_PLAN_FIELDS.map((field) => day[field]);
}

/**
 * The imported meal plans (anreise/db.py's save_meal_plan, correct_meal_days,
 * delete_meal_month, meal_days, meal_imports). Only months listed in
 * meal_imports are counted from `meals`; all others are estimated.
 */
@Injectable()
export class MealPlanService {
  constructor(private readonly database: DatabaseService) {}

  private get sqlite() {
    return this.database.sqlite;
  }

  days(month: Temporal.PlainYearMonth): MealPlanDay[] {
    const rows = this.sqlite
      .prepare(`SELECT day, ${COLUMNS} FROM meals WHERE day LIKE ? ORDER BY day`)
      .all(`${month.toString()}-%`) as MealRow[];
    return rows.map((row) => ({ ...row, day: Temporal.PlainDate.from(row.day) }));
  }

  /** Newest month first. */
  imports(): MealImport[] {
    return (
      this.sqlite.prepare("SELECT * FROM meal_imports ORDER BY month DESC").all() as MealImportRow[]
    ).map(toImport);
  }

  import(month: Temporal.PlainYearMonth): MealImport | undefined {
    const row = this.sqlite
      .prepare("SELECT * FROM meal_imports WHERE month = ?")
      .get(month.toString()) as MealImportRow | undefined;
    return row && toImport(row);
  }

  /** Replaces a whole month, including manual corrections. */
  save(
    month: Temporal.PlainYearMonth,
    days: readonly MealPlanDay[],
    filename: string,
    now: string,
  ): void {
    const remove = this.sqlite.prepare("DELETE FROM meals WHERE day LIKE ?");
    const insert = this.sqlite.prepare(
      `INSERT INTO meals (day, ${COLUMNS}) VALUES (?, ${PLACEHOLDERS})`,
    );
    const upsertImport = this.sqlite.prepare(
      "INSERT INTO meal_imports (month, filename, imported_at, corrected_at) VALUES (?, ?, ?, '')" +
        " ON CONFLICT(month) DO UPDATE SET filename = excluded.filename, imported_at = excluded.imported_at," +
        " corrected_at = ''",
    );
    this.sqlite.transaction(() => {
      remove.run(`${month.toString()}-%`);
      for (const day of days) {
        insert.run(day.day.toString(), ...values(day));
      }
      upsertImport.run(month.toString(), filename, now);
    })();
  }

  /** Takes over manually corrected day values. Returns the number of changed values. */
  correct(month: Temporal.PlainYearMonth, days: readonly MealPlanDay[], now: string): number {
    const before = new Map(this.days(month).map((day) => [day.day.toString(), day]));
    const upsert = this.sqlite.prepare(
      `INSERT INTO meals (day, ${COLUMNS}) VALUES (?, ${PLACEHOLDERS}) ON CONFLICT(day) DO UPDATE SET ` +
        MEAL_PLAN_FIELDS.map((field) => `${field} = excluded.${field}`).join(", "),
    );
    const markCorrected = this.sqlite.prepare(
      "UPDATE meal_imports SET corrected_at = ? WHERE month = ?",
    );
    return this.sqlite.transaction(() => {
      let changed = 0;
      for (const day of days) {
        const old = before.get(day.day.toString());
        const diff = MEAL_PLAN_FIELDS.filter(
          (field) => old === undefined || old[field] !== day[field],
        ).length;
        if (diff > 0) {
          changed += diff;
          upsert.run(day.day.toString(), ...values(day));
        }
      }
      if (changed > 0) {
        markCorrected.run(now, month.toString());
      }
      return changed;
    })();
  }

  delete(month: Temporal.PlainYearMonth): void {
    this.sqlite.transaction(() => {
      this.sqlite.prepare("DELETE FROM meals WHERE day LIKE ?").run(`${month.toString()}-%`);
      this.sqlite.prepare("DELETE FROM meal_imports WHERE month = ?").run(month.toString());
    })();
  }

  /** Month numbers of the given year that have an imported plan. */
  plannedMonths(year: number): Set<number> {
    const rows = this.sqlite
      .prepare("SELECT month FROM meal_imports WHERE month LIKE ?")
      .all(`${year}-%`) as {
      month: string;
    }[];
    return new Set(rows.map((row) => Temporal.PlainYearMonth.from(row.month).month));
  }

  /** All stored days of the given year, keyed by "YYYY-MM-DD". */
  plannedDays(year: number): Map<string, MealPlanValues> {
    const rows = this.sqlite
      .prepare(`SELECT day, ${COLUMNS} FROM meals WHERE day LIKE ?`)
      .all(`${year}-%`) as MealRow[];
    return new Map(rows.map(({ day, ...counts }) => [day, counts]));
  }
}
