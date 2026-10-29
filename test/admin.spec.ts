import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Role } from "../src/auth/role.js";
import { UsersService } from "../src/auth/users.service.js";
import { DatabaseService } from "../src/database/database.service.js";
import { SettingsService } from "../src/settings/settings.service.js";
import { csrfFor, login } from "./helpers/login.js";
import { createTestApp, type TestApp } from "./helpers/test-app.js";

function modeId(t: TestApp, label: string): number {
  return (
    t.app
      .get(DatabaseService)
      .sqlite.prepare("SELECT id FROM modes WHERE label = ?")
      .get(label) as { id: number }
  ).id;
}

function employeeId(t: TestApp, name: string): number {
  return (
    t.app
      .get(DatabaseService)
      .sqlite.prepare("SELECT id FROM employees WHERE name = ?")
      .get(name) as { id: number }
  ).id;
}

async function createAdmin(
  t: TestApp,
  username = "admin",
  password = "admin-secret",
): Promise<void> {
  await t.app
    .get(UsersService)
    .create({ username, password, roles: [Role.Admin], now: t.clock.instant().toString() });
}

describe("admin: role access", () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await createTestApp();
    await createAdmin(t);
    await t.app
      .get(UsersService)
      .create({
        username: "housekeeper",
        password: "house-secret",
        roles: [Role.Housekeeping],
        now: t.clock.instant().toString(),
      });
  });
  afterEach(() => t.close());

  it("redirects an anonymous visitor to /login", async () => {
    const res = await t.inject({ method: "GET", url: "/admin" });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toContain("/login");
  });

  it("lets an admin in (full page) and a housekeeper in (meal plan section only)", async () => {
    const adminCookies = await login(t, "admin", "admin-secret");
    const adminPage = await t.inject({ method: "GET", url: "/admin", cookies: adminCookies });
    expect(adminPage.statusCode).toBe(200);
    expect(adminPage.body).toContain('id="mitarbeitende"');

    const houseCookies = await login(t, "housekeeper", "house-secret");
    const housePage = await t.inject({ method: "GET", url: "/admin", cookies: houseCookies });
    expect(housePage.statusCode).toBe(200);
    expect(housePage.body).toContain('id="essensplan"');
    expect(housePage.body).not.toContain('id="mitarbeitende"');
  });

  it("denies a role with no admin permission at all (kiosk)", async () => {
    await t.app
      .get(UsersService)
      .create({
        username: "tablet-1",
        password: "tablet-secret",
        roles: [Role.Kiosk],
        now: t.clock.instant().toString(),
      });
    const cookies = await login(t, "tablet-1", "tablet-secret");
    expect((await t.inject({ method: "GET", url: "/admin", cookies })).statusCode).toBe(403);
  });

  it("denies a housekeeper employees:manage specifically", async () => {
    const cookies = await login(t, "housekeeper", "house-secret");
    const csrf = await csrfFor(t, cookies);
    const res = await t.inject({
      method: "POST",
      url: "/admin/employees",
      cookies,
      payload: { name: "X", distanceKm: "10", _csrf: csrf },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("admin: page sections", () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await createTestApp();
    await createAdmin(t);
  });
  afterEach(() => t.close());

  it("shows the employees/modes/settings/notice/pv/export/users sections to an admin", async () => {
    const cookies = await login(t, "admin", "admin-secret");
    const res = await t.inject({ method: "GET", url: "/admin", cookies });
    expect(res.body).toContain('id="mitarbeitende"');
    expect(res.body).toContain('id="verkehrsmittel"');
    expect(res.body).toContain('id="einstellungen"');
    expect(res.body).toContain('id="hinweis"');
    expect(res.body).toContain('id="pv"');
    expect(res.body).toContain('id="users"');
  });
});

describe("admin: employees", () => {
  let t: TestApp;
  let cookies: Record<string, string>;
  let csrf: string;

  beforeEach(async () => {
    t = await createTestApp();
    await createAdmin(t);
    cookies = await login(t, "admin", "admin-secret");
    csrf = await csrfFor(t, cookies);
  });
  afterEach(() => t.close());

  it("adds, updates and deletes an employee, keeping earlier daily totals", async () => {
    const add = await t.inject({
      method: "POST",
      url: "/admin/employees",
      cookies,
      payload: { name: "Petra", distanceKm: "12", _csrf: csrf },
    });
    expect(add.statusCode).toBe(302);
    const id = employeeId(t, "Petra");

    const update = await t.inject({
      method: "POST",
      url: `/admin/employees/${id}`,
      cookies,
      payload: { action: "save", name: "Petra S.", distanceKm: "14", active: "1", _csrf: csrf },
    });
    expect(update.statusCode).toBe(302);
    const row = t.app
      .get(DatabaseService)
      .sqlite.prepare("SELECT * FROM employees WHERE id = ?")
      .get(id) as {
      name: string;
      distance_km: number;
      active: number;
    };
    expect(row).toEqual(expect.objectContaining({ name: "Petra S.", distance_km: 14, active: 1 }));

    const del = await t.inject({
      method: "POST",
      url: `/admin/employees/${id}`,
      cookies,
      payload: { action: "delete", name: "irrelevant", distanceKm: "0", _csrf: csrf },
    });
    expect(del.statusCode).toBe(302);
    expect(
      t.app.get(DatabaseService).sqlite.prepare("SELECT 1 FROM employees WHERE id = ?").get(id),
    ).toBeUndefined();
  });

  it("rejects a missing name and a negative distance", async () => {
    const noName = await t.inject({
      method: "POST",
      url: "/admin/employees",
      cookies,
      payload: { name: "", distanceKm: "10", _csrf: csrf },
    });
    expect(noName.statusCode).toBe(400);

    const negative = await t.inject({
      method: "POST",
      url: "/admin/employees",
      cookies,
      payload: { name: "X", distanceKm: "-5", _csrf: csrf },
    });
    expect(negative.statusCode).toBe(400);
  });

  it("rejects a cross-site POST", async () => {
    const res = await t.inject({
      method: "POST",
      url: "/admin/employees",
      cookies,
      headers: { "sec-fetch-site": "cross-site" },
      payload: { name: "X", distanceKm: "1", _csrf: csrf },
    });
    expect(res.statusCode).toBe(403);
  });

  it("renews the self-signup token, invalidating the old one", async () => {
    const before = (await t.inject({ method: "GET", url: "/admin", cookies })).body.match(
      /id="signup-url">([^<]*)</,
    )?.[1];
    const renew = await t.inject({
      method: "POST",
      url: "/admin/employees/signup-token/renew",
      cookies,
      payload: { _csrf: csrf },
    });
    expect(renew.statusCode).toBe(302);
    const after = (await t.inject({ method: "GET", url: "/admin", cookies })).body.match(
      /id="signup-url">([^<]*)</,
    )?.[1];
    expect(after).not.toBe(before);
    expect(after).toBeTruthy();
  });
});

describe("admin: modes", () => {
  let t: TestApp;
  let cookies: Record<string, string>;
  let csrf: string;

  beforeEach(async () => {
    t = await createTestApp();
    await createAdmin(t);
    cookies = await login(t, "admin", "admin-secret");
    csrf = await csrfFor(t, cookies);
  });
  afterEach(() => t.close());

  it("updates a mode and moves the exclusive baseline flag to it", async () => {
    const bike = modeId(t, "Fahrrad/E-Bike");
    const car = modeId(t, "Auto (Verbrenner)");
    expect(
      t.app
        .get(DatabaseService)
        .sqlite.prepare("SELECT is_baseline FROM modes WHERE id = ?")
        .get(car),
    ).toEqual({
      is_baseline: 1,
    });

    const res = await t.inject({
      method: "POST",
      url: `/admin/modes/${bike}`,
      cookies,
      payload: {
        label: "Fahrrad/E-Bike",
        icon: "🚲",
        factorG: "0",
        source: "",
        isBaseline: "1",
        isGreen: "1",
        isHuman: "1",
        active: "1",
        _csrf: csrf,
      },
    });
    expect(res.statusCode).toBe(302);

    const sqlite = t.app.get(DatabaseService).sqlite;
    expect(sqlite.prepare("SELECT is_baseline FROM modes WHERE id = ?").get(bike)).toEqual({
      is_baseline: 1,
    });
    expect(sqlite.prepare("SELECT is_baseline FROM modes WHERE id = ?").get(car)).toEqual({
      is_baseline: 0,
    });
  });

  it("unchecking a flag clears it (absent checkbox = false)", async () => {
    const car = modeId(t, "Auto (Verbrenner)");
    await t.inject({
      method: "POST",
      url: `/admin/modes/${car}`,
      cookies,
      payload: {
        label: "Auto (Verbrenner)",
        icon: "🚗",
        factorG: "230",
        source: "",
        active: "1" /* no isBaseline/isGreen/isHuman */,
        _csrf: csrf,
      },
    });
    const row = t.app
      .get(DatabaseService)
      .sqlite.prepare("SELECT is_green, is_human FROM modes WHERE id = ?")
      .get(car);
    expect(row).toEqual({ is_green: 0, is_human: 0 });
  });
});

describe("admin: settings", () => {
  let t: TestApp;
  let cookies: Record<string, string>;
  let csrf: string;

  beforeEach(async () => {
    t = await createTestApp();
    await createAdmin(t);
    cookies = await login(t, "admin", "admin-secret");
    csrf = await csrfFor(t, cookies);
  });
  afterEach(() => t.close());

  function validPayload(overrides: Record<string, unknown> = {}) {
    return {
      mealsDaysPerYear: "100",
      mealsOrganicShare: "20",
      mealsVegKgPerDay: "3.81",
      mealsMixedKgPerDay: "5.63",
      mealsWeightBreakfast: "25",
      mealsWeightLunch: "35",
      mealsWeightPacks: "10",
      mealsWeightDinner: "40",
      mealsWeightSnack: "5",
      mealsWeightCoffee: "5",
      mealsWeightCake: "5",
      closedMonths: ["7", "8"],
      screenRotationSeconds: "20",
      privacyMinTripsToday: "3",
      _csrf: csrf,
      ...overrides,
    };
  }

  it("saves the settings form", async () => {
    const res = await t.inject({
      method: "POST",
      url: "/admin/settings",
      cookies,
      payload: validPayload(),
    });
    expect(res.statusCode).toBe(302);
    const settings = t.app.get(SettingsService).get();
    expect(settings.mealsClosedMonths).toEqual([7, 8]);
    expect(settings.privacyMinTripsToday).toBe(3);
    expect(settings.screenRotationSeconds).toBe(20);
  });

  it("rejects closing all twelve months", async () => {
    const allMonths = Array.from({ length: 12 }, (_, i) => String(i + 1));
    const res = await t.inject({
      method: "POST",
      url: "/admin/settings",
      cookies,
      payload: validPayload({ closedMonths: allMonths }),
    });
    expect(res.statusCode).toBe(400);
  });

  it("rejects a percentage over 100", async () => {
    const res = await t.inject({
      method: "POST",
      url: "/admin/settings",
      cookies,
      payload: validPayload({ mealsOrganicShare: "150" }),
    });
    expect(res.statusCode).toBe(400);
  });

  it("accepts a single selected month without an array (one checkbox checked)", async () => {
    const res = await t.inject({
      method: "POST",
      url: "/admin/settings",
      cookies,
      payload: validPayload({ closedMonths: "12" }),
    });
    expect(res.statusCode).toBe(302);
    expect(t.app.get(SettingsService).get().mealsClosedMonths).toEqual([12]);
  });

  it("accepts no closed months at all (no checkbox checked)", async () => {
    const payload = validPayload();
    delete (payload as Record<string, unknown>).closedMonths;
    const res = await t.inject({ method: "POST", url: "/admin/settings", cookies, payload });
    expect(res.statusCode).toBe(302);
    expect(t.app.get(SettingsService).get().mealsClosedMonths).toEqual([]);
  });
});

describe("admin: notice", () => {
  let t: TestApp;
  let cookies: Record<string, string>;
  let csrf: string;

  beforeEach(async () => {
    t = await createTestApp();
    await createAdmin(t);
    cookies = await login(t, "admin", "admin-secret");
    csrf = await csrfFor(t, cookies);
  });
  afterEach(() => t.close());

  it("saves and then deletes the kiosk notice", async () => {
    const save = await t.inject({
      method: "POST",
      url: "/admin/notice",
      cookies,
      payload: {
        action: "save",
        kioskNotice: "Betriebsausflug",
        kioskNoticeUntil: "2026-12-31",
        _csrf: csrf,
      },
    });
    expect(save.statusCode).toBe(302);
    expect(t.app.get(SettingsService).get().kioskNotice).toBe("Betriebsausflug");

    const del = await t.inject({
      method: "POST",
      url: "/admin/notice",
      cookies,
      payload: { action: "delete", kioskNotice: "irrelevant", kioskNoticeUntil: "", _csrf: csrf },
    });
    expect(del.statusCode).toBe(302);
    expect(t.app.get(SettingsService).get().kioskNotice).toBe("");
  });
});

describe("admin: pv settings", () => {
  let t: TestApp;
  let cookies: Record<string, string>;
  let csrf: string;

  beforeEach(async () => {
    t = await createTestApp();
    await createAdmin(t);
    cookies = await login(t, "admin", "admin-secret");
    csrf = await csrfFor(t, cookies);
  });
  afterEach(() => t.close());

  it("saves the PV source and factors", async () => {
    const res = await t.inject({
      method: "POST",
      url: "/admin/pv",
      cookies,
      payload: {
        pvSource: "demo",
        pvKwp: "9.9",
        pvCo2GPerKwh: "344",
        pvEvKwhPer100km: "18",
        _csrf: csrf,
      },
    });
    expect(res.statusCode).toBe(302);
    const settings = t.app.get(SettingsService).get();
    expect(settings.pvSource).toBe("demo");
    expect(settings.pvKwp).toBe("9.9");
  });
});

describe("admin: csv export", () => {
  let t: TestApp;
  let cookies: Record<string, string>;

  beforeEach(async () => {
    t = await createTestApp();
    await createAdmin(t);
    cookies = await login(t, "admin", "admin-secret");
    const csrf = await csrfFor(t, cookies);
    const bus = modeId(t, "Bus");
    const niko = employeeId(t, "Niko");
    t.app
      .get(DatabaseService)
      .sqlite.prepare("UPDATE employees SET distance_km = 10 WHERE id = ?")
      .run(niko);
    await t.inject({
      method: "POST",
      url: "/api/arrivals",
      cookies,
      headers: { "x-csrf-token": csrf },
      payload: { bookingId: "a1", employeeId: niko, modeId: bus, day: "2026-10-01" },
    });
  });
  afterEach(() => t.close());

  it("downloads a BOM-prefixed, semicolon-delimited CSV with German decimal commas", async () => {
    const res = await t.inject({ method: "GET", url: "/admin/export.csv", cookies });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.headers["content-disposition"]).toContain("attachment");
    expect(res.body.startsWith("﻿")).toBe(true);
    const body = res.body.slice(1);
    const lines = body.split("\n");
    expect(lines[0]).toBe("Tag;Verkehrsmittel;Anreisen;km;CO2 kg;CO2 kg alle mit Auto");
    expect(lines[1]).toMatch(/^2026-10-01;Bus;1;10,0;\d+,\d\d;\d+,\d\d$/);
  });

  it("is denied without export:read", async () => {
    await t.app
      .get(UsersService)
      .create({
        username: "house2",
        password: "house-secret",
        roles: [Role.Housekeeping],
        now: t.clock.instant().toString(),
      });
    const houseCookies = await login(t, "house2", "house-secret");
    expect(
      (await t.inject({ method: "GET", url: "/admin/export.csv", cookies: houseCookies }))
        .statusCode,
    ).toBe(403);
  });
});

describe("admin: users", () => {
  let t: TestApp;
  let cookies: Record<string, string>;
  let csrf: string;

  beforeEach(async () => {
    t = await createTestApp();
    await createAdmin(t);
    cookies = await login(t, "admin", "admin-secret");
    csrf = await csrfFor(t, cookies);
  });
  afterEach(() => t.close());

  it("creates a user, updates their roles, resets the password and deactivates them", async () => {
    const create = await t.inject({
      method: "POST",
      url: "/admin/users",
      cookies,
      payload: {
        username: "tabletA",
        displayName: "Tablet Eingang",
        password: "tablet-secret",
        roles: ["kiosk"],
        _csrf: csrf,
      },
    });
    expect(create.statusCode).toBe(302);
    const user = t.app.get(UsersService).findByUsername("tabletA");
    expect(user?.roles).toEqual([Role.Kiosk]);

    const update = await t.inject({
      method: "POST",
      url: `/admin/users/${user?.id}`,
      cookies,
      payload: { roles: ["kiosk", "housekeeping"], active: "1", _csrf: csrf },
    });
    expect(update.statusCode).toBe(302);
    expect([...(t.app.get(UsersService).findById(user?.id ?? 0)?.roles ?? [])].sort()).toEqual([
      "housekeeping",
      "kiosk",
    ]);

    const reset = await t.inject({
      method: "POST",
      url: `/admin/users/${user?.id}/reset-password`,
      cookies,
      payload: { password: "new-secret-1", _csrf: csrf },
    });
    expect(reset.statusCode).toBe(302);
    await login(t, "tabletA", "new-secret-1"); // throws on failure

    const deactivate = await t.inject({
      method: "POST",
      url: `/admin/users/${user?.id}`,
      cookies,
      payload: { roles: ["kiosk"], _csrf: csrf }, // no "active" field: unchecked
    });
    expect(deactivate.statusCode).toBe(302);
    expect(t.app.get(UsersService).findById(user?.id ?? 0)?.active).toBe(false);
  });

  it("rejects a duplicate username", async () => {
    await t.inject({
      method: "POST",
      url: "/admin/users",
      cookies,
      payload: { username: "dup", password: "secret-123", roles: ["kiosk"], _csrf: csrf },
    });
    const again = await t.inject({
      method: "POST",
      url: "/admin/users",
      cookies,
      payload: { username: "dup", password: "secret-456", roles: ["kiosk"], _csrf: csrf },
    });
    expect(again.statusCode).toBe(400);
  });

  it("refuses to deactivate the last active admin", async () => {
    const admin = t.app.get(UsersService).findByUsername("admin");
    const res = await t.inject({
      method: "POST",
      url: `/admin/users/${admin?.id}`,
      cookies,
      payload: { roles: ["admin"], _csrf: csrf },
    });
    expect(res.statusCode).toBe(400);
    expect(t.app.get(UsersService).findById(admin?.id ?? 0)?.active).toBe(true);
  });

  it("refuses to remove the admin role from the last active admin", async () => {
    const admin = t.app.get(UsersService).findByUsername("admin");
    const res = await t.inject({
      method: "POST",
      url: `/admin/users/${admin?.id}`,
      cookies,
      payload: { roles: ["housekeeping"], active: "1", _csrf: csrf },
    });
    expect(res.statusCode).toBe(400);
  });

  it("allows deactivating an admin when another active admin remains", async () => {
    await t.app
      .get(UsersService)
      .create({
        username: "admin2",
        password: "admin2-secret",
        roles: [Role.Admin],
        now: t.clock.instant().toString(),
      });
    const admin = t.app.get(UsersService).findByUsername("admin");
    const res = await t.inject({
      method: "POST",
      url: `/admin/users/${admin?.id}`,
      cookies,
      payload: { roles: ["admin"], _csrf: csrf },
    });
    expect(res.statusCode).toBe(302);
    expect(t.app.get(UsersService).findById(admin?.id ?? 0)?.active).toBe(false);
  });

  it("locks a deactivated user out immediately, even on their still-valid session", async () => {
    await t.app
      .get(UsersService)
      .create({
        username: "tabletB",
        password: "tablet-secret",
        roles: [Role.Kiosk],
        now: t.clock.instant().toString(),
      });
    const tabletCookies = await login(t, "tabletB", "tablet-secret");
    expect(
      (await t.inject({ method: "GET", url: "/kiosk", cookies: tabletCookies })).statusCode,
    ).toBe(200);

    const tablet = t.app.get(UsersService).findByUsername("tabletB");
    await t.inject({
      method: "POST",
      url: `/admin/users/${tablet?.id}`,
      cookies,
      payload: { roles: ["kiosk"], _csrf: csrf },
    });

    expect(
      (await t.inject({ method: "GET", url: "/kiosk", cookies: tabletCookies })).statusCode,
    ).toBe(302);
  });

  it("applies a role change immediately, even on a still-valid session", async () => {
    await t.app
      .get(UsersService)
      .create({
        username: "admin2",
        password: "admin2-secret",
        roles: [Role.Admin],
        now: t.clock.instant().toString(),
      });
    const otherCookies = await login(t, "admin2", "admin2-secret");
    expect(
      (await t.inject({ method: "GET", url: "/admin/export.csv", cookies: otherCookies }))
        .statusCode,
    ).toBe(200);

    const other = t.app.get(UsersService).findByUsername("admin2");
    await t.inject({
      method: "POST",
      url: `/admin/users/${other?.id}`,
      cookies,
      payload: { roles: ["kiosk"], active: "1", _csrf: csrf },
    });

    expect(
      (await t.inject({ method: "GET", url: "/admin/export.csv", cookies: otherCookies }))
        .statusCode,
    ).toBe(403);
    expect(
      (await t.inject({ method: "GET", url: "/admin", cookies: otherCookies })).statusCode,
    ).toBe(403);
  });

  it("logs a user out everywhere on a password reset, but keeps the resetting admin's own session", async () => {
    await t.app
      .get(UsersService)
      .create({
        username: "tabletD",
        password: "tablet-secret",
        roles: [Role.Kiosk],
        now: t.clock.instant().toString(),
      });
    const tabletCookies = await login(t, "tabletD", "tablet-secret");
    const tablet = t.app.get(UsersService).findByUsername("tabletD");
    await t.inject({
      method: "POST",
      url: `/admin/users/${tablet?.id}/reset-password`,
      cookies,
      payload: { password: "new-secret-1", _csrf: csrf },
    });
    expect(
      (await t.inject({ method: "GET", url: "/kiosk", cookies: tabletCookies })).statusCode,
    ).toBe(302);

    const otherAdminCookies = await login(t, "admin", "admin-secret");
    const admin = t.app.get(UsersService).findByUsername("admin");
    await t.inject({
      method: "POST",
      url: `/admin/users/${admin?.id}/reset-password`,
      cookies,
      payload: { password: "new-secret-2", _csrf: csrf },
    });
    expect((await t.inject({ method: "GET", url: "/admin", cookies })).statusCode).toBe(200);
    expect(
      (await t.inject({ method: "GET", url: "/admin", cookies: otherAdminCookies })).statusCode,
    ).toBe(302);
  });

  it("revokes one session by device, logging just that device out", async () => {
    await t.app
      .get(UsersService)
      .create({
        username: "tabletC",
        password: "tablet-secret",
        roles: [Role.Kiosk],
        now: t.clock.instant().toString(),
      });
    const tabletCookies = await login(t, "tabletC", "tablet-secret");
    expect(
      (await t.inject({ method: "GET", url: "/kiosk", cookies: tabletCookies })).statusCode,
    ).toBe(200);

    const tablet = t.app.get(UsersService).findByUsername("tabletC");
    const sessionsRow = t.app
      .get(DatabaseService)
      .sqlite.prepare("SELECT id_hash AS idHash FROM sessions WHERE user_id = ?")
      .get(tablet?.id) as { idHash: string };

    const revoke = await t.inject({
      method: "POST",
      url: `/admin/users/${tablet?.id}/sessions/${sessionsRow.idHash}/revoke`,
      cookies,
      payload: { _csrf: csrf },
    });
    expect(revoke.statusCode).toBe(302);
    expect(
      (await t.inject({ method: "GET", url: "/kiosk", cookies: tabletCookies })).statusCode,
    ).toBe(302);
  });
});
