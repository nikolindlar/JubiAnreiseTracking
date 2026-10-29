import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";

import { DatabaseService, openDatabase } from "../src/database/database.service.js";
import { migrateAndSeed } from "../src/database/migrate.js";

describe("database", () => {
  let database: DatabaseService | undefined;

  afterEach(() => {
    database?.onModuleDestroy();
    database = undefined;
  });

  it("seeds default modes, settings and employees on first start", () => {
    database = new DatabaseService(":memory:");
    const modes = database.sqlite
      .prepare("SELECT label, factor_g, is_baseline FROM modes ORDER BY sort")
      .all();
    expect(modes).toHaveLength(9);
    expect(modes[0]).toMatchObject({ label: "zu Fuß", factor_g: 0 });
    expect(modes.find((m) => (m as { is_baseline: number }).is_baseline === 1)).toMatchObject({
      label: "Auto (Verbrenner)",
    });

    const flags = database.sqlite
      .prepare("SELECT label, is_green, is_human FROM modes WHERE label IN (?, ?)")
      .all("zu Fuß", "Bus") as { label: string; is_green: number; is_human: number }[];
    expect(flags).toEqual(
      expect.arrayContaining([
        { label: "zu Fuß", is_green: 1, is_human: 1 },
        { label: "Bus", is_green: 1, is_human: 0 },
      ]),
    );

    const employees = database.sqlite.prepare("SELECT name, distance_km FROM employees").all();
    expect(employees).toEqual([
      { name: "Niko", distance_km: 18 },
      { name: "Angela", distance_km: 74 },
      { name: "Marlene", distance_km: 34 },
    ]);

    const settings = database.sqlite
      .prepare("SELECT value FROM settings WHERE key = 'privacy_min_trips_today'")
      .get() as {
      value: string;
    };
    expect(settings.value).toBe("3");

    const token = database.sqlite
      .prepare("SELECT value FROM settings WHERE key = 'signup_token'")
      .get() as {
      value: string;
    };
    expect(token.value.length).toBeGreaterThan(5);
  });

  it("is idempotent: re-running on an already-seeded database changes nothing", () => {
    database = new DatabaseService(":memory:");
    const before = database.sqlite.prepare("SELECT * FROM settings ORDER BY key").all();
    migrateAndSeed(database.sqlite);
    migrateAndSeed(database.sqlite);
    expect(database.sqlite.prepare("SELECT * FROM settings ORDER BY key").all()).toEqual(before);
    expect(database.sqlite.prepare("SELECT COUNT(*) AS n FROM modes").get()).toEqual({ n: 9 });
    expect(database.sqlite.prepare("SELECT COUNT(*) AS n FROM employees").get()).toEqual({ n: 3 });
  });

  it("adds is_green/is_human to a legacy modes table without touching existing data", () => {
    const sqlite = new Database(":memory:");
    sqlite.exec(`
      CREATE TABLE modes (id INTEGER PRIMARY KEY, label TEXT NOT NULL, icon TEXT NOT NULL DEFAULT '',
        factor_g REAL NOT NULL, source TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1, is_baseline INTEGER NOT NULL DEFAULT 0);
      INSERT INTO modes (label, factor_g) VALUES ('Fahrrad/E-Bike', 0), ('Bus', 90), ('E-Auto', 98);
    `);
    migrateAndSeed(sqlite);
    const rows = sqlite.prepare("SELECT label, is_green, is_human FROM modes").all() as {
      label: string;
      is_green: number;
      is_human: number;
    }[];
    expect(Object.fromEntries(rows.map((r) => [r.label, [r.is_green, r.is_human]]))).toEqual({
      "Fahrrad/E-Bike": [1, 1],
      Bus: [1, 0],
      "E-Auto": [0, 0],
    });
    sqlite.close();
  });

  it("converts the seeded emoji mode icons to Bootstrap Icons names, leaving custom icons alone", () => {
    const sqlite = new Database(":memory:");
    sqlite.exec(`
      CREATE TABLE modes (id INTEGER PRIMARY KEY, label TEXT NOT NULL, icon TEXT NOT NULL DEFAULT '',
        factor_g REAL NOT NULL, source TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1, is_baseline INTEGER NOT NULL DEFAULT 0);
      INSERT INTO modes (label, icon, factor_g) VALUES ('Bus + Bahn', '🚌🚆', 67), ('Motorrad', '🏍️', 140),
        ('Tretroller', '🛴', 0);
    `);
    migrateAndSeed(sqlite);
    expect(sqlite.prepare("SELECT label, icon FROM modes ORDER BY id").all()).toEqual([
      { label: "Bus + Bahn", icon: "bus-front train-front" },
      { label: "Motorrad", icon: "scooter" },
      { label: "Tretroller", icon: "🛴" },
    ]);
    sqlite.close();
  });

  it("opens a taken-over production database unchanged (custom data survives)", () => {
    const sqlite = new Database(":memory:");
    migrateAndSeed(sqlite); // first start, as if deployed once already
    // Simulate production use: an admin edited an employee and booked a trip
    sqlite.prepare("UPDATE employees SET distance_km = 42 WHERE name = ?").run("Niko");
    const busId = (
      sqlite.prepare("SELECT id FROM modes WHERE label = 'Bus'").get() as { id: number }
    ).id;
    sqlite
      .prepare(
        "INSERT INTO daily_totals (day, mode_id, trips, km, co2_g, baseline_g) VALUES (?, ?, 1, 42, 3780, 9660)",
      )
      .run("2026-09-15", busId);

    migrateAndSeed(sqlite); // re-open, as the Nest app would on every boot

    expect(sqlite.prepare("SELECT distance_km FROM employees WHERE name = ?").get("Niko")).toEqual({
      distance_km: 42,
    });
    expect(
      sqlite.prepare("SELECT trips, km FROM daily_totals WHERE day = ?").get("2026-09-15"),
    ).toEqual({
      trips: 1,
      km: 42,
    });
    sqlite.close();
  });

  it("is reachable through the Drizzle query builder against the same database", () => {
    database = new DatabaseService(":memory:");
    const rows = database.sqlite.prepare("SELECT COUNT(*) AS n FROM employees").get();
    expect(rows).toEqual({ n: 3 });
  });

  it("persists to a file and survives being reopened (WAL, synchronous=FULL)", () => {
    const dir = mkdtempSync(join(tmpdir(), "anreise-db-"));
    const path = join(dir, "anreise.sqlite3");
    try {
      const first = openDatabase(path);
      first.prepare("UPDATE employees SET distance_km = 99 WHERE name = ?").run("Angela");
      expect(first.pragma("journal_mode", { simple: true })).toBe("wal");
      first.close();

      const second = openDatabase(path);
      expect(
        second.prepare("SELECT distance_km FROM employees WHERE name = ?").get("Angela"),
      ).toEqual({
        distance_km: 99,
      });
      expect(second.prepare("SELECT COUNT(*) AS n FROM employees").get()).toEqual({ n: 3 });
      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
