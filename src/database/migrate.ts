import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";

import type Database from "better-sqlite3";

import {
  DEFAULT_EMPLOYEES,
  DEFAULT_MODE_FLAGS,
  DEFAULT_MODES,
  DEFAULT_SETTINGS,
} from "./seed-data.de.js";

const MIGRATIONS_DIR = join(import.meta.dirname, "migrations");

interface ColumnInfo {
  name: string;
}

function columnNames(sqlite: Database.Database, table: string): Set<string> {
  return new Set((sqlite.pragma(`table_info(${table})`) as ColumnInfo[]).map((c) => c.name));
}

function addColumnsIfMissing(
  sqlite: Database.Database,
  table: string,
  columns: Record<string, string>,
): string[] {
  const existing = columnNames(sqlite, table);
  const added: string[] = [];
  for (const [name, ddl] of Object.entries(columns)) {
    if (!existing.has(name)) {
      sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
      added.push(name);
    }
  }
  return added;
}

function applyDefaultModeFlags(sqlite: Database.Database): void {
  const statement = sqlite.prepare("UPDATE modes SET is_green = ?, is_human = ? WHERE label = ?");
  for (const [label, { isGreen, isHuman }] of DEFAULT_MODE_FLAGS) {
    statement.run(isGreen ? 1 : 0, isHuman ? 1 : 0, label);
  }
}

/** `secrets.token_urlsafe(9)`-equivalent: a short, URL-safe random token for self-signup links. */
export function newSignupToken(): string {
  return randomBytes(9).toString("base64url");
}

/**
 * Creates the schema (no-op against an existing production database), adds
 * columns introduced after the baseline, and seeds defaults on first start.
 * Direct port of anreise/db.py's init_db; idempotent, safe to run on every boot.
 */
export function migrateAndSeed(sqlite: Database.Database): void {
  sqlite.exec(readFileSync(join(MIGRATIONS_DIR, "0000_baseline.sql"), "utf8"));
  sqlite.exec(readFileSync(join(MIGRATIONS_DIR, "0001_auth_and_receipts.sql"), "utf8"));
  sqlite.exec(readFileSync(join(MIGRATIONS_DIR, "0002_pv.sql"), "utf8"));
  sqlite.exec(readFileSync(join(MIGRATIONS_DIR, "0003_mode_icons.sql"), "utf8"));

  const addedModeColumns = addColumnsIfMissing(sqlite, "modes", {
    is_green: "is_green INTEGER NOT NULL DEFAULT 0",
    is_human: "is_human INTEGER NOT NULL DEFAULT 0",
  });
  if (addedModeColumns.length > 0) {
    applyDefaultModeFlags(sqlite);
  }

  addColumnsIfMissing(sqlite, "employees", {
    self_added: "self_added TEXT NOT NULL DEFAULT ''",
  });

  const addedMealColumns = addColumnsIfMissing(sqlite, "meals", {
    arrivals: "arrivals INTEGER NOT NULL DEFAULT 0",
    packs: "packs INTEGER NOT NULL DEFAULT 0",
    coffee: "coffee INTEGER NOT NULL DEFAULT 0",
    cake: "cake INTEGER NOT NULL DEFAULT 0",
    snack: "snack INTEGER NOT NULL DEFAULT 0",
  });
  if (addedMealColumns.includes("packs")) {
    sqlite.exec("UPDATE meals SET packs = MAX(0, breakfast - lunch)");
  }

  addColumnsIfMissing(sqlite, "meal_imports", {
    corrected_at: "corrected_at TEXT NOT NULL DEFAULT ''",
  });

  const modeCount = (sqlite.prepare("SELECT COUNT(*) AS n FROM modes").get() as { n: number }).n;
  if (modeCount === 0) {
    const insert = sqlite.prepare(
      "INSERT INTO modes (label, icon, factor_g, source, sort, is_baseline) VALUES (?, ?, ?, ?, ?, ?)",
    );
    DEFAULT_MODES.forEach((mode, sort) => {
      insert.run(mode.label, mode.icon, mode.factorG, mode.source, sort, mode.isBaseline ? 1 : 0);
    });
    applyDefaultModeFlags(sqlite);
  }

  const insertSetting = sqlite.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)");
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    insertSetting.run(key, value);
  }
  const signupToken = sqlite
    .prepare("SELECT value FROM settings WHERE key = 'signup_token'")
    .get() as { value: string } | undefined;
  if (!signupToken?.value) {
    sqlite
      .prepare(
        "INSERT INTO settings (key, value) VALUES ('signup_token', ?)" +
          " ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(newSignupToken());
  }

  const employeeCount = (
    sqlite.prepare("SELECT COUNT(*) AS n FROM employees").get() as { n: number }
  ).n;
  if (employeeCount === 0) {
    const insert = sqlite.prepare("INSERT INTO employees (name, distance_km) VALUES (?, ?)");
    for (const employee of DEFAULT_EMPLOYEES) {
      insert.run(employee.name, employee.distanceKm);
    }
  }
}
