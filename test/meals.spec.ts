import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Role } from "../src/auth/role.js";
import { UsersService } from "../src/auth/users.service.js";
import { DatabaseService } from "../src/database/database.service.js";
import { MEAL_PLAN_FIELDS } from "../src/meals/meal-fields.js";
import { MealPlanService } from "../src/meals/meal-plan.service.js";
import { SettingsService } from "../src/settings/settings.service.js";
import { FixedClock } from "./helpers/fixed-clock.js";
import { csrfFor, login } from "./helpers/login.js";
import { makeNew, multipartUpload, newFile } from "./helpers/meal-plan-fixtures.js";
import { createTestApp, type TestApp } from "./helpers/test-app.js";

type Cookies = Record<string, string>;

function unescapeHtml(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

async function upload(
  t: TestApp,
  cookies: Cookies,
  csrf: string,
  file: Buffer | undefined,
  filename?: string,
) {
  const { payload, headers } = multipartUpload(file, { _csrf: csrf }, filename);
  return t.inject({ method: "POST", url: "/admin/meal-plans", cookies, payload, headers });
}

async function confirmFromPreview(t: TestApp, cookies: Cookies, csrf: string, page: string) {
  const data = unescapeHtml(/name="data" value="([^"]*)"/.exec(page)?.[1] ?? "");
  return t.inject({
    method: "POST",
    url: "/admin/meal-plans/confirm",
    cookies,
    payload: { _csrf: csrf, data, filename: "plan.xlsx" },
  });
}

interface MealsDashboard {
  date: string;
  plannedMonths: number[];
  today: Record<string, number | boolean> | null;
  mealsToDate: Record<string, number>;
  vegKg: number;
  savedKg: number;
  openDaysTotal: number;
  openDaysToDate: number;
  daysToDate: number;
  yearSavedKg: number;
  organicShare: number;
  openToday: boolean;
  daysPerYear: number;
  weights: Record<string, number>;
  compare: { label: string; factor: number } | null;
}

async function nutrition(t: TestApp): Promise<MealsDashboard> {
  const res = await t.inject({ method: "GET", url: "/api/dashboard/meals" });
  expect(res.statusCode).toBe(200);
  return res.json();
}

async function createUser(t: TestApp, username: string, roles: Role[]): Promise<void> {
  await t.app
    .get(UsersService)
    .create({ username, password: `${username}-secret`, roles, now: t.clock.instant().toString() });
}

// Ports of tests/test_app.py's nutrition tests
describe("meals dashboard API (estimated values)", () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await createTestApp();
  });
  afterEach(() => t.close());

  it("counts the estimated catering days up to today", async () => {
    const d = await nutrition(t); // today: 2026-10-01
    expect(d.openDaysTotal).toBe(334); // Jan–Nov 2026
    expect(d.openDaysToDate).toBe(274); // 1.1.–1.10.
    expect(d.daysToDate).toBeCloseTo((20000 * 274) / 334);
    expect(d.vegKg).toBeCloseTo(d.daysToDate * 3.81);
    expect(d.savedKg).toBeCloseTo(d.daysToDate * (5.63 - 3.81));
    expect(d.yearSavedKg).toBeCloseTo(20000 * 1.82);
    expect(d.organicShare).toBe(50);
    expect(d.openToday).toBe(true);
    expect(d.compare?.label.startsWith("München–")).toBe(true);
    expect(d.date).toBe("2026-10-01");
  });

  it("is closed in a closed month", async () => {
    t.clock.set("2026-12-15T10:00");
    const d = await nutrition(t);
    expect(d.openToday).toBe(false);
    expect(d.today).toBeNull();
    expect(d.daysToDate).toBeCloseTo(20000);
  });

  it("follows the settings", async () => {
    t.app.get(SettingsService).set({
      mealsDaysPerYear: 18000,
      mealsOrganicShare: 60.5,
      mealsVegKgPerDay: 3.5,
      mealsMixedKgPerDay: 5.5,
      mealsClosedMonths: [1, 12],
    });
    t.clock.set("2026-01-20T10:00");
    const d = await nutrition(t);
    expect(d.openToday).toBe(false);
    expect(d.daysToDate).toBe(0);
    expect(d.openDaysTotal).toBe(365 - 31 - 31);
    expect(d.organicShare).toBe(60.5);
    expect(d.daysPerYear).toBe(18000);
  });

  it("reports the meal weights from the settings", async () => {
    t.app.get(SettingsService).set({
      mealsWeightBreakfast: 20,
      mealsWeightLunch: 40,
      mealsWeightPacks: 30,
      mealsWeightDinner: 40,
      mealsWeightSnack: 20,
      mealsWeightCoffee: 2,
      mealsWeightCake: 10,
    });
    expect((await nutrition(t)).weights).toEqual({
      breakfast: 20,
      lunch: 40,
      packs: 30,
      dinner: 40,
      snack: 20,
      coffee: 2,
      cake: 10,
    });
  });

  it("redirects the legacy API path and renders the public page", async () => {
    const legacy = await t.inject({ method: "GET", url: "/api/dashboard/verpflegung" });
    expect(legacy.statusCode).toBe(301);
    expect(legacy.headers.location).toBe("/api/dashboard/meals");
    const page = await t.inject({ method: "GET", url: "/dashboard/meals" });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("/static/js/dashboard-meals.js");
  });
});

// Ports of tests/test_essensplan.py (HTTP part)
describe("meal plan import", () => {
  let t: TestApp;
  let cookies: Cookies;
  let csrf: string;

  beforeEach(async () => {
    // Python's app.state["today"] for these tests; set before login, as moving the clock later expires the session
    t = await createTestApp({ clock: FixedClock.at("2026-10-02T10:00") });
    await createUser(t, "admin", [Role.Admin]);
    cookies = await login(t, "admin", "admin-secret");
    csrf = await csrfFor(t, cookies);
  });
  afterEach(() => t.close());

  it("uploads, previews (storing nothing), confirms and feeds the dashboard", async () => {
    const preview = await upload(t, cookies, csrf, await newFile());
    expect(preview.statusCode).toBe(200);
    expect(preview.body).toContain("September 2026 und Oktober 2026 übernehmen");
    expect(preview.body).not.toContain("bereits importiert");
    expect((await nutrition(t)).plannedMonths).toEqual([]); // the preview stores nothing

    const confirmed = await confirmFromPreview(t, cookies, csrf, preview.body);
    expect(confirmed.statusCode).toBe(302);
    expect(confirmed.headers.location).toBe("/admin#essensplan");
    const d = await nutrition(t);
    expect(d.plannedMonths).toEqual([9, 10]);
    expect(d.today).toEqual({
      breakfast: 64,
      lunch: 0,
      packs: 64,
      coffee: 6,
      cake: 6,
      dinner: 45,
      snack: 0,
      estimated: false,
    });
    // Jan–Aug estimated, September and October from the plan
    const perDay = 20000 / 334;
    const estimated = perDay * 243;
    expect(d.mealsToDate.breakfast).toBeCloseTo(estimated + 43 + 42 + 64);
    expect(d.mealsToDate.coffee).toBe(6);
    const main =
      estimated * 1.0 + (43 + 42 + 64) * 0.25 + (70 + 42 + 64) * 0.4 + (42 + 58 + 45) * 0.35;
    const extra = 6 * 0.03 + 6 * 0.08;
    expect(d.vegKg).toBeCloseTo((main + extra) * 3.81);
    // Coffee and cake save nothing
    expect(d.savedKg).toBeCloseTo(main * (5.63 - 3.81));

    const admin = await t.inject({ method: "GET", url: "/admin", cookies });
    expect(admin.body).toContain("Oktober 2026");
    expect(admin.body).toContain("/admin/meal-plans/2026-10");

    // Delete → estimated again
    const deleted = await t.inject({
      method: "POST",
      url: "/admin/meal-plans/2026-10/delete",
      cookies,
      payload: { _csrf: csrf },
    });
    expect(deleted.statusCode).toBe(302);
    expect((await nutrition(t)).plannedMonths).toEqual([9]);

    // A plan day without meals: no guests (not estimated)
    await confirmFromPreview(t, cookies, csrf, preview.body);
    t.clock.set("2026-10-03T10:00");
    expect((await nutrition(t)).today).toBeNull();
  });

  it("imports the good sheets of a file with a bad one", async () => {
    const bad = { title: "Plan Nov", year: 2026, month: 11, options: { weekdayShift: 3 } };
    let page = (await upload(t, cookies, csrf, await newFile([bad]))).body;
    expect(page).toContain("Blatt „Plan Nov“ wird nicht übernommen");
    expect(page).toContain("September 2026 und Oktober 2026 übernehmen");
    page = (await upload(t, cookies, csrf, await makeNew([bad]))).body;
    expect(page).not.toContain("übernehmen</button>");
  });

  it("shows file-level errors and asks for a file", async () => {
    let res = await upload(t, cookies, csrf, Buffer.from("kein excel"), "plan.xls");
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("Die Datei „plan.xls“ konnte nicht übernommen werden.");
    expect(res.body).toContain("keine lesbare Excel-Datei");
    res = await upload(t, cookies, csrf, undefined);
    expect(res.body).toContain("Bitte eine Datei auswählen.");
    // A full Windows path is reduced to the file name
    res = await upload(t, cookies, csrf, Buffer.from("x"), "C:\\Users\\hw\\Plan.xlsx");
    expect(res.body).toContain("„Plan.xlsx“");
  });

  it("corrects single values and warns before an upload overwrites the corrections", async () => {
    await confirmFromPreview(
      t,
      cookies,
      csrf,
      (await upload(t, cookies, csrf, await newFile())).body,
    );

    let page = (await t.inject({ method: "GET", url: "/admin/meal-plans/2026-10", cookies })).body;
    expect(page).toContain('name="2026-10-02_coffee" value="6"');
    const form = Object.fromEntries(
      [...page.matchAll(/name="(2026-10-\d\d_\w+)" value="([^"]*)"/g)].map((m) => [
        m[1] ?? "",
        m[2] ?? "",
      ]),
    );
    expect(Object.keys(form)).toHaveLength(31 * MEAL_PLAN_FIELDS.length);

    // An invalid value: nothing is stored, the typed values are shown again
    const bad = await t.inject({
      method: "POST",
      url: "/admin/meal-plans/2026-10",
      cookies,
      payload: { ...form, _csrf: csrf, "2026-10-02_coffee": "zehn", "2026-10-02_dinner": "50" },
    });
    expect(bad.statusCode).toBe(200);
    expect(bad.body).toContain("Nicht gespeichert");
    expect(bad.body).toContain("Kaffee am 2.");
    expect(bad.body).toContain('name="2026-10-02_coffee" value="zehn"');
    expect((await nutrition(t)).today?.dinner).toBe(45);

    const good = await t.inject({
      method: "POST",
      url: "/admin/meal-plans/2026-10",
      cookies,
      payload: {
        ...form,
        _csrf: csrf,
        "2026-10-02_coffee": "10",
        "2026-10-02_dinner": "50",
        "2026-10-03_snack": "",
      },
    });
    expect(good.statusCode).toBe(302);
    expect(good.headers.location).toBe("/admin/meal-plans/2026-10?changed=2");
    page = (await t.inject({ method: "GET", url: String(good.headers.location), cookies })).body;
    expect(page).toContain("2 Werte geändert");
    expect(page).toContain("Zuletzt manuell korrigiert");
    const today = (await nutrition(t)).today;
    expect([today?.coffee, today?.dinner, today?.cake]).toEqual([10, 50, 6]);
    expect(
      t.app.get(MealPlanService).import(Temporal.PlainYearMonth.from("2026-10"))?.correctedAt,
    ).toBe("2026-10-02T10:00");

    // A new upload warns that the corrections get lost, and resets them
    page = (await upload(t, cookies, csrf, await newFile())).body;
    expect(page).toContain("bereits importiert");
    expect(page).toContain("gehen dabei verloren");
    await confirmFromPreview(t, cookies, csrf, page);
    expect((await nutrition(t)).today?.coffee).toBe(6);
    page = (await t.inject({ method: "GET", url: "/admin/meal-plans/2026-10", cookies })).body;
    expect(page).not.toContain("Zuletzt manuell korrigiert");
  });

  it("requires login, a same-origin request, an imported month and valid preview data", async () => {
    const anonymous = await upload(t, {}, "", await newFile());
    expect(anonymous.statusCode).toBe(302);
    expect(anonymous.headers.location).toContain("/login");
    expect((await t.inject({ method: "GET", url: "/admin/meal-plans/2026-10" })).statusCode).toBe(
      302,
    );

    expect(
      (await t.inject({ method: "GET", url: "/admin/meal-plans/2026-10", cookies })).statusCode,
    ).toBe(404); // not imported
    expect(
      (await t.inject({ method: "GET", url: "/admin/meal-plans/kaputt", cookies })).statusCode,
    ).toBe(404);
    expect(
      (await t.inject({ method: "GET", url: "/admin/meal-plans/2026-13", cookies })).statusCode,
    ).toBe(404);

    await confirmFromPreview(
      t,
      cookies,
      csrf,
      (await upload(t, cookies, csrf, await newFile())).body,
    );
    // Correction, upload, confirm and delete from another site
    const crossSite = { "sec-fetch-site": "cross-site" };
    expect(
      (
        await t.inject({
          method: "POST",
          url: "/admin/meal-plans/2026-10",
          cookies,
          headers: crossSite,
          payload: {},
        })
      ).statusCode,
    ).toBe(403);
    const { payload, headers } = multipartUpload(await newFile(), { _csrf: csrf });
    expect(
      (
        await t.inject({
          method: "POST",
          url: "/admin/meal-plans",
          cookies,
          headers: { ...headers, ...crossSite },
          payload,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await t.inject({
          method: "POST",
          url: "/admin/meal-plans/confirm",
          cookies,
          headers: crossSite,
          payload: { data: "[]" },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await t.inject({
          method: "POST",
          url: "/admin/meal-plans/2026-10/delete",
          cookies,
          headers: crossSite,
          payload: {},
        })
      ).statusCode,
    ).toBe(403);

    const bad = [{ year: 2026, month: 11, days: [{ day: "2026-11-01", breakfast: -1 }] }];
    for (const data of [
      JSON.stringify(bad),
      "{",
      "[]",
      JSON.stringify([{ year: 2026, month: 2, days: [] }]),
    ]) {
      const res = await t.inject({
        method: "POST",
        url: "/admin/meal-plans/confirm",
        cookies,
        payload: { _csrf: csrf, data },
      });
      expect(res.statusCode, data).toBe(400);
    }
    expect(
      t.app
        .get(MealPlanService)
        .imports()
        .map((imported) => imported.month.toString()),
    ).toEqual(["2026-10", "2026-09"]);
  });

  it("rejects uploads over 5 MB", async () => {
    const res = await upload(t, cookies, csrf, Buffer.alloc(5 * 1024 * 1024 + 1));
    expect(res.statusCode).toBe(413);
  });
});

describe("meal plan: housekeeping access", () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await createTestApp();
    await createUser(t, "housekeeper", [Role.Housekeeping]);
    await createUser(t, "tablet", [Role.Kiosk]);
  });
  afterEach(() => t.close());

  it("lets housekeeping import and correct, and shows them only the meal plan section", async () => {
    const cookies = await login(t, "housekeeper", "housekeeper-secret");
    const csrf = await csrfFor(t, cookies);
    const admin = await t.inject({ method: "GET", url: "/admin", cookies });
    expect(admin.body).toContain('id="essensplan"');
    expect(admin.body).not.toContain('id="einstellungen"');
    expect(admin.body).not.toContain('id="mitarbeitende"');

    const preview = await upload(t, cookies, csrf, await newFile());
    expect(preview.statusCode).toBe(200);
    expect((await confirmFromPreview(t, cookies, csrf, preview.body)).statusCode).toBe(302);
    expect(
      (await t.inject({ method: "GET", url: "/admin/meal-plans/2026-10", cookies })).statusCode,
    ).toBe(200);
    // …but not the catering settings that the estimate is based on
    const settings = await t.inject({
      method: "POST",
      url: "/admin/settings",
      cookies,
      payload: { _csrf: csrf },
    });
    expect(settings.statusCode).toBe(403);
  });

  it("denies a kiosk device", async () => {
    const cookies = await login(t, "tablet", "tablet-secret");
    const csrf = await csrfFor(t, cookies);
    expect((await upload(t, cookies, csrf, await newFile())).statusCode).toBe(403);
    expect(
      (await t.inject({ method: "GET", url: "/admin/meal-plans/2026-10", cookies })).statusCode,
    ).toBe(403);
  });
});

describe("meal plan: database", () => {
  let dir: string | undefined;
  let database: DatabaseService | undefined;

  afterEach(() => {
    database?.onModuleDestroy();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
    database = undefined;
    dir = undefined;
  });

  it("migrates the first meal schema (no packs/coffee columns, no corrected_at)", () => {
    dir = mkdtempSync(join(tmpdir(), "anreise-meals-"));
    const path = join(dir, "old.sqlite3");
    const old = new Database(path);
    old.exec(`
      CREATE TABLE meals (day TEXT PRIMARY KEY, breakfast INTEGER NOT NULL DEFAULT 0,
        lunch INTEGER NOT NULL DEFAULT 0, dinner INTEGER NOT NULL DEFAULT 0,
        departures INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE meal_imports (month TEXT PRIMARY KEY, filename TEXT NOT NULL DEFAULT '',
        imported_at TEXT NOT NULL);
      INSERT INTO meals VALUES ('2026-11-06', 43, 13, 43, 0);
      INSERT INTO meal_imports VALUES ('2026-11', 'alt.xlsx', '2026-10-08T10:00');
    `);
    old.close();

    database = new DatabaseService(path);
    const service = new MealPlanService(database);
    const month = Temporal.PlainYearMonth.from("2026-11");
    const [day] = service.days(month);
    expect(day?.packs).toBe(30);
    expect(day?.coffee).toBe(0);
    expect(service.import(month)?.correctedAt).toBe("");
  });
});
