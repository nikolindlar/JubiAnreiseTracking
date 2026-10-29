import { afterEach, describe, expect, it } from "vitest";

import { DatabaseService } from "../src/database/database.service.js";
import {
  closedMonths,
  SettingsRangeError,
  SettingsService,
} from "../src/settings/settings.service.js";

describe("SettingsService", () => {
  let database: DatabaseService;
  let settings: SettingsService;

  afterEach(() => {
    database.onModuleDestroy();
  });

  function create(): SettingsService {
    database = new DatabaseService(":memory:");
    return new SettingsService(database);
  }

  it("reads the seeded defaults, typed and in camelCase", () => {
    settings = create();
    const values = settings.get();
    expect(values.privacyMinTripsToday).toBe(3);
    expect(values.screenRotationSeconds).toBe(30);
    expect(values.mealsVegKgPerDay).toBeCloseTo(3.81);
    expect(values.mealsMixedKgPerDay).toBeCloseTo(5.63);
    expect(values.mealsClosedMonths).toEqual([12]);
    expect(values.kioskNotice).toBe("");
    expect(values.signupToken.length).toBeGreaterThan(5);
  });

  it("round-trips a value written with a German decimal comma", () => {
    settings = create();
    database.sqlite
      .prepare("UPDATE settings SET value = '60,5' WHERE key = 'meals_organic_share'")
      .run();
    expect(settings.get().mealsOrganicShare).toBe(60.5);
  });

  it("persists only the given keys and leaves the rest untouched", () => {
    settings = create();
    const before = settings.get();
    settings.set({ mealsDaysPerYear: 18000, screenRotationSeconds: 45 });
    const after = settings.get();
    expect(after.mealsDaysPerYear).toBe(18000);
    expect(after.screenRotationSeconds).toBe(45);
    expect(after.privacyMinTripsToday).toBe(before.privacyMinTripsToday);
    expect(after.kioskNotice).toBe(before.kioskNotice);
  });

  it("stores closed months as a sorted, de-duplicated list", () => {
    settings = create();
    settings.set({ mealsClosedMonths: [12, 1, 1, 7] });
    expect(settings.get().mealsClosedMonths).toEqual([1, 7, 12]);
  });

  it("rejects an out-of-range value and keeps the stored value unchanged", () => {
    settings = create();
    expect(() => settings.set({ mealsOrganicShare: 150 })).toThrow(SettingsRangeError);
    expect(settings.get().mealsOrganicShare).toBe(50);
  });

  it("parses closed-months lists the same way the comma and semicolon forms do", () => {
    expect(closedMonths("1,12")).toEqual([1, 12]);
    expect(closedMonths("1;12")).toEqual([1, 12]);
    expect(closedMonths("")).toEqual([]);
    expect(closedMonths("0,13,7")).toEqual([7]);
  });
});
