import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Role } from "../src/auth/role.js";
import { UsersService } from "../src/auth/users.service.js";
import { compare, DISTANCE_COMPARISONS, FLIGHT_COMPARISONS } from "../src/commute/comparisons.js";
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

function setEmployeeDistance(t: TestApp, employeeId: number, km: number): void {
  t.app
    .get(DatabaseService)
    .sqlite.prepare("UPDATE employees SET distance_km = ? WHERE id = ?")
    .run(km, employeeId);
}

function addEmployee(t: TestApp, name: string, km: number): number {
  return Number(
    t.app
      .get(DatabaseService)
      .sqlite.prepare("INSERT INTO employees (name, distance_km) VALUES (?, ?)")
      .run(name, km).lastInsertRowid,
  );
}

interface BookResult {
  readonly statusCode: number;
  readonly bookingId: string;
  readonly ok: boolean;
  readonly alreadyRecorded?: boolean;
  readonly undoToken?: string;
  readonly undoSeconds?: number;
}

async function bookArrival(
  t: TestApp,
  cookies: Record<string, string>,
  csrf: string,
  employeeId: number,
  modeIdValue: number,
  day = "2026-10-01",
  bookingId = randomUUID(),
): Promise<BookResult> {
  const res = await t.inject({
    method: "POST",
    url: "/api/arrivals",
    cookies,
    headers: { "x-csrf-token": csrf },
    payload: { bookingId, employeeId, modeId: modeIdValue, day },
  });
  const body = res.statusCode === 201 ? res.json() : {};
  return { statusCode: res.statusCode, bookingId, ok: res.statusCode === 201, ...body };
}

async function undoArrival(
  t: TestApp,
  cookies: Record<string, string>,
  csrf: string,
  bookingId: string,
  undoToken: string | undefined,
) {
  return t.inject({
    method: "DELETE",
    url: `/api/arrivals/${encodeURIComponent(bookingId)}`,
    cookies,
    headers: { "x-csrf-token": csrf },
    payload: { undoToken: undoToken ?? "" },
  });
}

async function dashboard(t: TestApp) {
  return (await t.inject({ method: "GET", url: "/api/dashboard/commute" })).json();
}

describe("commute: comparisons", () => {
  it("returns no comparison for zero or less", () => {
    expect(compare(0, DISTANCE_COMPARISONS)).toBeNull();
  });

  it("picks the largest entry that fits, with a factor", () => {
    const c = compare(57, DISTANCE_COMPARISONS);
    expect(c?.label).toBe("München–Jubi");
    expect(c?.factor).toBeCloseTo(0.5);
  });

  it("falls back to the smallest entry (factor > 1) for a huge value", () => {
    const c = compare(112236, DISTANCE_COMPARISONS);
    expect(c?.label).toBe("um die Erde");
    expect(c?.factor).toBeCloseTo(2.8, 1);
  });

  it("matches an exact multiple of a flight comparison", () => {
    const c = compare(1216 * 210 * 2, FLIGHT_COMPARISONS);
    expect(c?.label).toBe("München–Mallorca");
    expect(c?.factor).toBeCloseTo(2);
  });
});

async function createKiosk(
  t: TestApp,
  username = "tablet",
): Promise<{ cookies: Record<string, string>; csrf: string }> {
  await t.app
    .get(UsersService)
    .create({
      username,
      password: "tablet-secret",
      roles: [Role.Kiosk],
      now: t.clock.instant().toString(),
    });
  const cookies = await login(t, username, "tablet-secret");
  const csrf = await csrfFor(t, cookies);
  return { cookies, csrf };
}

describe("commute: kiosk page", () => {
  let t: TestApp;
  let cookies: Record<string, string>;

  beforeEach(async () => {
    t = await createTestApp();
    ({ cookies } = await createKiosk(t));
  });
  afterEach(() => t.close());

  it("renders the names and modes to someone logged in as kiosk", async () => {
    const res = await t.inject({ method: "GET", url: "/kiosk", cookies });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("Niko");
    expect(res.body).toContain("Bus + Bahn");
    expect(res.body).toContain('"csrf":'); // embedded for kiosk.js to send as the x-csrf-token header
  });

  it("shows the kiosk notice when one is set and not expired", async () => {
    t.app
      .get(SettingsService)
      .set({ kioskNotice: "Betriebsausflug am Freitag", kioskNoticeUntil: "2026-12-31" });
    const res = await t.inject({ method: "GET", url: "/kiosk", cookies });
    expect(res.body).toContain("Betriebsausflug am Freitag");
  });

  it("hides an expired kiosk notice", async () => {
    t.app
      .get(SettingsService)
      .set({ kioskNotice: "Längst vorbei", kioskNoticeUntil: "2026-09-01" });
    const res = await t.inject({ method: "GET", url: "/kiosk", cookies });
    expect(res.body).not.toContain("Längst vorbei");
  });

  it("redirects to /login when nobody is logged in", async () => {
    const res = await t.inject({ method: "GET", url: "/kiosk" });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("/login?next=%2Fkiosk");
  });
});

describe("commute: booking", () => {
  let t: TestApp;
  let cookies: Record<string, string>;
  let csrf: string;

  beforeEach(async () => {
    t = await createTestApp();
    ({ cookies, csrf } = await createKiosk(t));
  });
  afterEach(() => t.close());

  it("aggregates arrivals without storing a name, and keeps the schema name-free", async () => {
    setEmployeeDistance(t, 1, 10); // Niko
    setEmployeeDistance(t, 2, 20); // Angela
    const bike = modeId(t, "Fahrrad/E-Bike");
    const car = modeId(t, "Auto (Verbrenner)");
    expect((await bookArrival(t, cookies, csrf, 1, bike)).ok).toBe(true);
    expect((await bookArrival(t, cookies, csrf, 2, car)).ok).toBe(true);

    const d = await dashboard(t);
    expect(d.today.trips).toBe(2);
    expect(d.today.km).toBe(30);
    expect(d.today.co2G).toBeCloseTo(20 * 230);
    expect(d.today.baselineG).toBeCloseTo(30 * 230);

    const columns = t.app
      .get(DatabaseService)
      .sqlite.prepare("PRAGMA table_info(daily_totals)")
      .all() as {
      name: string;
    }[];
    expect(columns.some((c) => c.name === "employee_id")).toBe(false);
  });

  it("separates today from the running year, and the year from the next", async () => {
    setEmployeeDistance(t, 1, 10);
    const bus = modeId(t, "Bus");
    await bookArrival(t, cookies, csrf, 1, bus, "2026-10-01");

    t.clock.set("2026-10-02T10:00");
    await bookArrival(t, cookies, csrf, 1, bus, "2026-10-02");

    let d = await dashboard(t);
    expect(d.today.trips).toBe(1);
    expect(d.yearTotal.trips).toBe(2);

    t.clock.set("2027-01-01T10:00");
    d = await dashboard(t);
    expect(d.yearTotal.trips).toBe(0);
    t.clock.set("2026-10-01T10:00");
  });

  it("fixes CO2 at booking time: a later factor change does not rewrite history", async () => {
    setEmployeeDistance(t, 1, 10);
    const bus = modeId(t, "Bus");
    await bookArrival(t, cookies, csrf, 1, bus, "2026-10-01");
    t.app
      .get(DatabaseService)
      .sqlite.prepare("UPDATE modes SET factor_g = 100 WHERE id = ?")
      .run(bus);

    const d = await dashboard(t);
    expect(d.today.co2G).toBeCloseTo(10 * 90);
  });

  it("rejects an unknown employee or mode with 400", async () => {
    const res = await bookArrival(t, cookies, csrf, 999, 1);
    expect(res.statusCode).toBe(400);
  });

  it("rejects a day older than yesterday", async () => {
    const bus = modeId(t, "Bus");
    const res = await bookArrival(t, cookies, csrf, 1, bus, "2026-09-29");
    expect(res.statusCode).toBe(400);
  });

  it("accepts yesterday (the tablet was offline) but not tomorrow", async () => {
    const bus = modeId(t, "Bus");
    setEmployeeDistance(t, 3, 5); // Marlene
    expect((await bookArrival(t, cookies, csrf, 3, bus, "2026-09-30")).ok).toBe(true);
    expect((await bookArrival(t, cookies, csrf, 3, bus, "2026-10-02")).statusCode).toBe(400);
  });

  it("is denied without login, but the dashboard stays public", async () => {
    const booking = await t.inject({ method: "POST", url: "/api/arrivals", payload: {} });
    expect(booking.statusCode).toBe(401);
    expect((await t.inject({ method: "GET", url: "/api/dashboard/commute" })).statusCode).toBe(200);
  });
});

describe("commute: undo", () => {
  let t: TestApp;
  let cookies: Record<string, string>;
  let csrf: string;

  beforeEach(async () => {
    t = await createTestApp();
    ({ cookies, csrf } = await createKiosk(t));
    setEmployeeDistance(t, 1, 18);
    setEmployeeDistance(t, 2, 18);
  });
  afterEach(() => t.close());

  it("reverts a booking, leaving the other one intact, and the token works only once", async () => {
    const bus = modeId(t, "Bus");
    await bookArrival(t, cookies, csrf, 1, bus);
    const second = await bookArrival(t, cookies, csrf, 2, bus);
    expect(second.undoSeconds).toBe(20);
    expect(second.undoToken).toBeTruthy();

    expect(
      (await undoArrival(t, cookies, csrf, second.bookingId, second.undoToken)).json(),
    ).toEqual({ ok: true });

    const d = await dashboard(t);
    expect(d.today.trips).toBe(1);
    expect(d.today.km).toBe(18);
    expect(d.today.co2G).toBeCloseTo(18 * 90);

    // The mark can only be used once
    expect(
      (await undoArrival(t, cookies, csrf, second.bookingId, second.undoToken)).statusCode,
    ).toBe(410);
  });

  it("removes the daily_totals row entirely when the last trip for a mode is undone", async () => {
    const bus = modeId(t, "Bus");
    const booked = await bookArrival(t, cookies, csrf, 1, bus);
    await undoArrival(t, cookies, csrf, booked.bookingId, booked.undoToken);
    const count = (
      t.app.get(DatabaseService).sqlite.prepare("SELECT COUNT(*) AS n FROM daily_totals").get() as {
        n: number;
      }
    ).n;
    expect(count).toBe(0);
  });

  it("expires the undo window and keeps the booking", async () => {
    const bus = modeId(t, "Bus");
    const booked = await bookArrival(t, cookies, csrf, 1, bus);
    t.clock.advance({ seconds: 20 + 10 + 1 }); // UNDO_SECONDS + UNDO_GRACE_SECONDS, then some
    expect(
      (await undoArrival(t, cookies, csrf, booked.bookingId, booked.undoToken)).statusCode,
    ).toBe(410);
    expect((await dashboard(t)).today.trips).toBe(1);
  });

  it("requires login and a valid token", async () => {
    const bus = modeId(t, "Bus");
    const booked = await bookArrival(t, cookies, csrf, 1, bus);

    const anonymous = await t.inject({
      method: "DELETE",
      url: `/api/arrivals/${booked.bookingId}`,
      payload: { undoToken: booked.undoToken },
    });
    expect(anonymous.statusCode).toBe(401);

    expect((await undoArrival(t, cookies, csrf, booked.bookingId, "wrong-token")).statusCode).toBe(
      410,
    );
    expect((await undoArrival(t, cookies, csrf, booked.bookingId, undefined)).statusCode).toBe(410);
    expect((await dashboard(t)).today.trips).toBe(1);
  });
});

describe("commute: privacy threshold", () => {
  let t: TestApp;
  let cookies: Record<string, string>;
  let csrf: string;
  let settings: SettingsService;

  beforeEach(async () => {
    t = await createTestApp();
    ({ cookies, csrf } = await createKiosk(t));
    settings = t.app.get(SettingsService);
    settings.set({ privacyMinTripsToday: 3 });
    setEmployeeDistance(t, 1, 18);
    setEmployeeDistance(t, 2, 34);
    setEmployeeDistance(t, 3, 34);
  });
  afterEach(() => t.close());

  it("hides today everywhere until the threshold is reached, then reveals it all at once", async () => {
    const car = modeId(t, "Auto (Verbrenner)");
    const bike = modeId(t, "Fahrrad/E-Bike");
    t.clock.set("2026-09-30T10:00");
    await bookArrival(t, cookies, csrf, 2, car, "2026-09-30");
    t.clock.set("2026-10-01T10:00");
    const before = await dashboard(t);

    for (const employeeId of [1, 3]) {
      await bookArrival(t, cookies, csrf, employeeId, bike, "2026-10-01");
      const d = await dashboard(t);
      expect(d.today.hidden).toBe(true);
      expect(d.today.trips).toBe(0);
      for (const key of ["yearTotal", "byMode", "humanKm", "monthly", "records", "compare"]) {
        expect(d[key]).toEqual(before[key]);
      }
    }

    await bookArrival(t, cookies, csrf, 2, car, "2026-10-01");
    const after = await dashboard(t);
    expect(after.today.hidden).toBe(false);
    expect(after.today.trips).toBe(3);
    expect(after.yearTotal.trips).toBe(4);
  });

  it("re-hides today after an undo drops it back below the threshold", async () => {
    const bus = modeId(t, "Bus");
    const bookings = await Promise.all(
      [1, 2, 3].map((employeeId) => bookArrival(t, cookies, csrf, employeeId, bus)),
    );
    expect((await dashboard(t)).today.hidden).toBe(false);

    const last = bookings.at(-1)!;
    await undoArrival(t, cookies, csrf, last.bookingId, last.undoToken);
    const d = await dashboard(t);
    expect(d.today.hidden).toBe(true);
    expect(d.yearTotal.trips).toBe(0);
  });
});

describe("commute: settings", () => {
  it("seeds the privacy threshold as 3 by default (before a test harness zeroes it)", () => {
    const database = new DatabaseService(":memory:");
    try {
      expect(new SettingsService(database).get().privacyMinTripsToday).toBe(3);
    } finally {
      database.onModuleDestroy();
    }
  });

  it("reports the harness-configured threshold on the dashboard", async () => {
    const t = await createTestApp();
    try {
      expect((await dashboard(t)).minTripsToday).toBe(0);
    } finally {
      await t.close();
    }
  });

  it("reflects an updated privacy threshold on the dashboard", async () => {
    const t = await createTestApp();
    try {
      t.app.get(SettingsService).set({ privacyMinTripsToday: 5 });
      expect((await dashboard(t)).minTripsToday).toBe(5);
    } finally {
      await t.close();
    }
  });
});

describe("commute: records and streaks", () => {
  it("finds the best day and the longest streak, breaking only on real low-trip days", async () => {
    const t = await createTestApp({
      clock: (await import("./helpers/fixed-clock.js")).FixedClock.at("2026-03-02T10:00"),
    });
    try {
      const { cookies, csrf } = await createKiosk(t);
      const bike = modeId(t, "Fahrrad/E-Bike");
      const car = modeId(t, "Auto (Verbrenner)");
      const bus = modeId(t, "Bus");
      setEmployeeDistance(t, 1, 18);
      setEmployeeDistance(t, 2, 74);
      setEmployeeDistance(t, 3, 34);
      const extra = [
        addEmployee(t, "P0", 10),
        addEmployee(t, "P1", 10),
        addEmployee(t, "P2", 10),
        addEmployee(t, "P3", 10),
      ];
      const employees = [1, 2, 3, ...extra];

      async function day(date: string, green: number): Promise<void> {
        t.clock.set(`${date}T10:00`);
        for (let i = 0; i < 5; i++) {
          const mode = i < green ? bike : car;
          await bookArrival(t, cookies, csrf, employees[i]!, mode, date);
        }
      }

      await day("2026-03-02", 3); // 60%
      await day("2026-03-03", 4); // 80% -> best day
      await day("2026-03-04", 1); // 20% -> streak breaks
      await day("2026-03-09", 3);
      await day("2026-03-10", 3);
      await day("2026-03-11", 5); // 100% -> new best day, streak of 3

      t.clock.set("2026-03-12T10:00");
      await bookArrival(t, cookies, csrf, 1, bus, "2026-03-12"); // only 1 trip: does not count

      const d = await dashboard(t);
      expect(d.records.bestDay).toEqual({ day: "2026-03-11", share: 1 });
      expect(d.records.longestStreak).toBe(3);
      expect(d.records.daysCounted).toBe(6);
      expect(d.staff).toBe(7);
      expect(d.today.trips).toBe(1);
      expect(d.yearTotal.trips).toBe(31);
      expect(d.yearTotal.greenShare).toBeCloseTo(20 / 31);
      // Bike km: distances 18, 74, 34, 10, 10; each day the first `green` people
      expect(d.humanKm).toBeCloseTo(126 + 136 + 18 + 126 + 126 + 146);
      expect(d.yearTotal.avgGPerKm).toBeCloseTo(d.yearTotal.co2G / d.yearTotal.km);
      expect(d.compare.distance.label).toBeTruthy();
      const byLabel = Object.fromEntries(d.byMode.map((m: { label: string }) => [m.label, m]));
      expect(byLabel.Bus.trips).toBe(1);
      expect(byLabel.Bus.isGreen).toBe(true);
      expect(byLabel.Bus.isHuman).toBe(false);
    } finally {
      await t.close();
    }
  });
});

describe("commute: durability", () => {
  it("a booking is visible right after a simulated crash (new app instance, same database)", async () => {
    const database = new DatabaseService(":memory:");
    const first = await createTestApp({ database });
    const { cookies, csrf } = await createKiosk(first);
    setEmployeeDistance(first, 1, 18);
    const bus = modeId(first, "Bus");
    await bookArrival(first, cookies, csrf, 1, bus);
    // Deliberately not closing `first`: closing it would close the shared database too

    const second = await createTestApp({ database, clock: first.clock });
    try {
      expect((await dashboard(second)).today.trips).toBe(1);
    } finally {
      await second.close();
    }
  });

  it("counts the same bookingId only once, even if the client retries", async () => {
    const t = await createTestApp();
    try {
      const { cookies, csrf } = await createKiosk(t);
      setEmployeeDistance(t, 1, 18);
      const bus = modeId(t, "Bus");
      const bookingId = randomUUID();
      const first = await bookArrival(t, cookies, csrf, 1, bus, "2026-10-01", bookingId);
      const retry = await bookArrival(t, cookies, csrf, 1, bus, "2026-10-01", bookingId);
      expect(first.alreadyRecorded).toBe(false);
      expect(retry.alreadyRecorded).toBe(true);
      expect((await dashboard(t)).today.trips).toBe(1);
    } finally {
      await t.close();
    }
  });

  it("gives 410 for an undo after a restart, and the booking stays", async () => {
    const database = new DatabaseService(":memory:");
    const first = await createTestApp({ database });
    const { cookies, csrf } = await createKiosk(first);
    setEmployeeDistance(first, 1, 18);
    const bus = modeId(first, "Bus");
    const booked = await bookArrival(first, cookies, csrf, 1, bus);
    // Deliberately not closing `first`

    const second = await createTestApp({ database, clock: first.clock });
    try {
      const { cookies: cookies2, csrf: csrf2 } = await createKiosk(second, "tablet2");
      expect(
        (await undoArrival(second, cookies2, csrf2, booked.bookingId, booked.undoToken)).statusCode,
      ).toBe(410);
      expect((await dashboard(second)).today.trips).toBe(1);
    } finally {
      await second.close();
    }
  });
});
