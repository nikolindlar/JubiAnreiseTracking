import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Role } from "../src/auth/role.js";
import { UsersService } from "../src/auth/users.service.js";
import { DatabaseService } from "../src/database/database.service.js";
import { PvCollector } from "../src/pv/pv-collector.js";
import { pvOverview, type PvSettings } from "../src/pv/pv-overview.js";
import { recordReading } from "../src/pv/pv-recorder.js";
import {
  DemoSource,
  FroniusSource,
  parseMeter,
  parsePowerFlow,
  type PvReading,
} from "../src/pv/sources.js";
import { SettingsService } from "../src/settings/settings.service.js";
import { FixedClock } from "./helpers/fixed-clock.js";
import { csrfFor, login } from "./helpers/login.js";
import { createTestApp, type TestApp } from "./helpers/test-app.js";

const TZ = "Europe/Berlin";

// Format of the Fronius Solar API v1 (GEN24/Verto: E_Day/E_Year = null)
const POWERFLOW = {
  Body: {
    Data: {
      Site: {
        Mode: "meter",
        P_PV: 12000.0,
        P_Grid: -4500.0,
        P_Load: -7500.0,
        P_Akku: null,
        E_Day: null,
        E_Year: null,
        E_Total: 1_000_000.0,
        rel_Autonomy: 100.0,
        rel_SelfConsumption: 62.5,
      },
    },
  },
  Head: { Status: { Code: 0 } },
};

function meter(consumed: number, produced: number, newNames = false) {
  const [importKey, exportKey] = newNames
    ? ["SMARTMETER_ENERGYACTIVE_CONSUMED_SUM_F64", "SMARTMETER_ENERGYACTIVE_PRODUCED_SUM_F64"]
    : ["EnergyReal_WAC_Sum_Consumed", "EnergyReal_WAC_Sum_Produced"];
  return { Body: { Data: { "0": { [importKey]: consumed, [exportKey]: produced } } } };
}

/** Local wall time on 2026-06-15 (or the given day) in Berlin. */
function at(hour: number, minute = 0, day = "2026-06-15"): Temporal.Instant {
  return Temporal.PlainDate.from(day)
    .toZonedDateTime({ timeZone: TZ, plainTime: { hour, minute } })
    .toInstant();
}

function reading(
  pvW: number,
  gridW: number,
  pvTotalWh: number | null = null,
  importTotalWh: number | null = null,
  exportTotalWh: number | null = null,
): PvReading {
  return { pvW, gridW, loadW: pvW + gridW, pvTotalWh, importTotalWh, exportTotalWh };
}

interface DailyRow {
  pv_wh: number;
  import_wh: number;
  export_wh: number;
  peak_w: number;
}

// Ports of tests/test_pv.py
describe("PV: Solar API parsing", () => {
  it("parses power flow and meter counters", () => {
    expect(parsePowerFlow(POWERFLOW)).toEqual({
      pvW: 12000,
      gridW: -4500,
      loadW: 7500,
      pvTotalWh: 1_000_000,
    });
    const night = {
      Body: { Data: { Site: { P_PV: null, P_Grid: 800.0, P_Load: null, E_Total: 5.0 } } },
    };
    expect(parsePowerFlow(night)).toEqual({ pvW: 0, gridW: 800, loadW: 800, pvTotalWh: 5 });
    expect(parseMeter(meter(100, 200))).toEqual({ importTotalWh: 100, exportTotalWh: 200 });
    expect(parseMeter(meter(100, 200, true))).toEqual({ importTotalWh: 100, exportTotalWh: 200 });
    expect(parseMeter({ Body: { Data: {} } })).toEqual({
      importTotalWh: null,
      exportTotalWh: null,
    });
    expect(() => parsePowerFlow({ Body: {} })).toThrow(/Site/);
  });

  it("produces a plausible demo system", async () => {
    const source = new DemoSource(17000, 1);
    const noon = await source.read(Temporal.ZonedDateTime.from("2026-06-15T13:00[Europe/Berlin]"));
    const night = await source.read(Temporal.ZonedDateTime.from("2026-06-15T02:00[Europe/Berlin]"));
    expect(noon.pvW).toBeGreaterThan(5000);
    expect(noon.pvW).toBeLessThanOrEqual(17000);
    expect(night.pvW).toBe(0);
    expect(noon.gridW).toBeCloseTo((noon.loadW ?? 0) - noon.pvW);
  });
});

describe("PV: recording", () => {
  let database: DatabaseService;
  const daily = () => database.sqlite.prepare("SELECT * FROM pv_daily").get() as DailyRow;

  beforeEach(() => {
    database = new DatabaseService(":memory:");
  });
  afterEach(() => database.onModuleDestroy());

  it("uses the counters where there are some", () => {
    recordReading(database.sqlite, reading(10000, -4000, 1000, 50, 20), at(12), TZ);
    recordReading(database.sqlite, reading(10000, -4000, 3000, 60, 1520), at(12, 10), TZ);
    const d = daily();
    expect([d.pv_wh, d.import_wh, d.export_wh, d.peak_w]).toEqual([2000, 10, 1500, 10000]);
  });

  it("integrates the power without counters, but not over long gaps", () => {
    recordReading(database.sqlite, reading(6000, -2000), at(12), TZ);
    recordReading(database.sqlite, reading(6000, -2000), at(12, 10), TZ); // 10 min
    recordReading(database.sqlite, reading(0, 1000), at(13, 10), TZ); // gap > 15 min → not integrated
    const d = daily();
    expect(d.pv_wh).toBeCloseTo(1000);
    expect(d.export_wh).toBeCloseTo(2000 / 6);
    expect(d.import_wh).toBe(0);
  });

  it("ignores a counter reset", () => {
    recordReading(database.sqlite, reading(1000, 0, 5000, 0, 0), at(12), TZ);
    recordReading(database.sqlite, reading(1000, 0, 10, 0, 0), at(12, 1), TZ);
    expect(daily().pv_wh).toBeCloseTo(1000 / 60, 1);
  });

  it("books a poll to the local day and keeps samples for three days", () => {
    // 23:30 UTC on June 14 is already June 15 in Berlin
    recordReading(
      database.sqlite,
      reading(0, 500),
      Temporal.Instant.from("2026-06-14T22:30:00Z"),
      TZ,
    );
    expect((database.sqlite.prepare("SELECT day FROM pv_daily").get() as { day: string }).day).toBe(
      "2026-06-15",
    );
    recordReading(
      database.sqlite,
      reading(0, 500),
      Temporal.Instant.from("2026-06-18T22:31:00Z"),
      TZ,
    );
    expect(
      (database.sqlite.prepare("SELECT COUNT(*) n FROM pv_samples").get() as { n: number }).n,
    ).toBe(1);
  });
});

describe("PV: overview", () => {
  let database: DatabaseService;
  const settings: PvSettings = {
    pvSource: "demo",
    pvKwp: "20",
    pvCo2GPerKwh: 344,
    pvEvKwhPer100km: 18,
  };
  const today = Temporal.PlainDate.from("2026-06-15");

  beforeEach(() => {
    database = new DatabaseService(":memory:");
  });
  afterEach(() => database.onModuleDestroy());

  it("computes self-use, autarky, CO2 and specific yield, and lets live values go stale", () => {
    recordReading(database.sqlite, reading(0, 0, 0, 0, 0), at(8), TZ);
    // 10 kWh PV, 6 exported, 1 imported
    recordReading(database.sqlite, reading(8000, -3000, 10000, 1000, 6000), at(8, 20), TZ);
    const o = pvOverview(database.sqlite, today, settings, at(8, 22), TZ);
    const y = o.yearTotal;
    expect([y.pvKwh, y.exportKwh, y.importKwh, y.selfUseKwh, y.loadKwh]).toEqual([10, 6, 1, 4, 5]);
    expect(y.selfUseShare).toBeCloseTo(0.4);
    expect(y.autarky).toBeCloseTo(0.8);
    expect(y.co2AvoidedKg).toBeCloseTo(10 * 0.344);
    expect(y.specificYield).toBeCloseTo(0.5);
    expect(o.live?.pvKw).toBe(8);
    expect(o.live?.gridKw).toBe(-3);
    expect(o.monthly[5]).toBe(10);
    expect(o.monthly[0]).toBeNull();
    expect(o.monthlyPrev).toBeNull();
    expect(o.curve).toHaveLength(2);
    expect(o.configured && o.demo).toBe(true);
    // Live values go stale
    expect(pvOverview(database.sqlite, today, settings, at(9), TZ).live).toBeNull();
  });

  it("averages the samples of a 15-minute slot", () => {
    recordReading(database.sqlite, reading(1000, 0), at(12, 0), TZ);
    recordReading(database.sqlite, reading(3000, 0), at(12, 5), TZ);
    recordReading(database.sqlite, reading(5000, 0), at(12, 14), TZ);
    recordReading(database.sqlite, reading(7000, 0), at(12, 15), TZ);
    const o = pvOverview(database.sqlite, today, settings, at(12, 16), TZ);
    expect(o.curve.map((point) => [point.t - o.dayStart, point.pvKw])).toEqual([
      [12 * 3600, 3],
      [12 * 3600 + 900, 7],
    ]);
  });

  it("puts the curve on the local day, also on a 23-hour DST day", () => {
    const dstDay = Temporal.PlainDate.from("2026-03-29");
    recordReading(database.sqlite, reading(500, 0), at(3, 30, "2026-03-29"), TZ); // 03:30 CEST, just after the switch
    const o = pvOverview(database.sqlite, dstDay, settings, at(3, 31, "2026-03-29"), TZ);
    expect(o.dayEnd - o.dayStart).toBe(23 * 3600);
    expect(o.curve).toHaveLength(1);
    // 00:00 CET → 03:30 CEST is 2.5 real hours = slot 10
    expect(o.curve[0]?.t).toBe(o.dayStart + 10 * 900);
  });

  it("reports the previous year per month", () => {
    recordReading(database.sqlite, reading(1000, 0, 0), at(12, 0, "2025-07-01"), TZ);
    recordReading(database.sqlite, reading(1000, 0, 4000), at(12, 10, "2025-07-01"), TZ);
    const o = pvOverview(database.sqlite, today, settings, at(12), TZ);
    expect(o.monthlyPrev?.[6]).toBe(4);
    expect(o.monthly.every((value) => value === null)).toBe(true);
  });
});

describe("PV: app", () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await createTestApp({ clock: FixedClock.at("2026-06-15T12:00") });
  });
  afterEach(() => t.close());

  it("does not start the collector in tests", () => {
    expect(t.app.get(PvCollector).running).toBe(false);
  });

  it("shows the dashboard without a system, and keeps it out of the rotation", async () => {
    expect((await t.inject({ method: "GET", url: "/dashboard/pv" })).statusCode).toBe(200);
    const d = (await t.inject({ method: "GET", url: "/api/dashboard/pv" })).json();
    expect(d.configured).toBe(false);
    expect(d.live).toBeNull();
    expect(d.timeZone).toBe(TZ);
    const meals = await t.inject({ method: "GET", url: "/dashboard/meals?reception=1" });
    expect(meals.body).not.toContain("/dashboard/pv?reception=1");
  });

  it("saves the settings, joins the rotation and shows the admin status", async () => {
    await t.app
      .get(UsersService)
      .create({
        username: "admin",
        password: "admin-secret",
        roles: [Role.Admin],
        now: t.clock.instant().toString(),
      });
    const cookies = await login(t, "admin", "admin-secret");
    const csrf = await csrfFor(t, cookies);
    const saved = await t.inject({
      method: "POST",
      url: "/admin/pv",
      cookies,
      payload: {
        _csrf: csrf,
        pvSource: " demo ",
        pvKwp: "19,8",
        pvCo2GPerKwh: "350",
        pvEvKwhPer100km: "17",
      },
    });
    expect(saved.statusCode).toBe(302);
    const s = t.app.get(SettingsService).get();
    expect([s.pvSource, s.pvKwp, s.pvCo2GPerKwh, s.pvEvKwhPer100km]).toEqual([
      "demo",
      "19.8",
      350,
      17,
    ]);

    const meals = await t.inject({ method: "GET", url: "/dashboard/meals?reception=1" });
    expect(meals.body).toContain("/dashboard/pv?reception=1");
    expect(meals.body).toContain("Gleich: Sonnenstrom");
    expect((await t.inject({ method: "GET", url: "/dashboard/pv?reception=1" })).body).toContain(
      "/dashboard/commute?reception=1",
    );
    const d = (await t.inject({ method: "GET", url: "/api/dashboard/pv" })).json();
    expect(d.configured && d.demo).toBe(true);
    expect(d.co2GPerKwh).toBe(350);

    let admin = (await t.inject({ method: "GET", url: "/admin", cookies })).body;
    expect(admin).toContain("PV-Anlage");
    expect(admin).toContain("noch keine Daten");
    expect(admin).toContain("ANREISE_PV_COLLECTOR"); // the collector is off in tests

    await t.app.get(PvCollector).poll();
    admin = (await t.inject({ method: "GET", url: "/admin", cookies })).body;
    expect(admin).toContain("verbunden");
    const live = (await t.inject({ method: "GET", url: "/api/dashboard/pv" })).json();
    expect(live.live.pvKw).toBeGreaterThan(0);
    expect(live.curve).toHaveLength(1);

    t.clock.advance({ minutes: 10 });
    admin = (await t.inject({ method: "GET", url: "/admin", cookies })).body;
    expect(admin).toContain("keine aktuellen Daten");
  });

  it("keeps a poll error for the admin status and does nothing without a source", async () => {
    const collector = t.app.get(PvCollector);
    await collector.poll();
    expect(collector.lastError).toBeNull();
    expect(
      (t.database.sqlite.prepare("SELECT COUNT(*) n FROM pv_samples").get() as { n: number }).n,
    ).toBe(0);

    // Nothing listens on port 1: connection refused
    t.app.get(SettingsService).set({ pvSource: "127.0.0.1:1" });
    await collector.poll();
    expect(collector.lastError).toMatch(/fetch failed|ECONNREFUSED/);
  });
});

describe("PV: Fronius source over HTTP", () => {
  let server: Server;
  let host: string;
  let meterStatus = 200;

  beforeEach(async () => {
    server = createServer((req, res) => {
      if (req.url === "/solar_api/v1/GetPowerFlowRealtimeData.fcgi") {
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(POWERFLOW));
      } else if (req.url === "/solar_api/v1/GetMeterRealtimeData.cgi?Scope=System") {
        res
          .writeHead(meterStatus, { "content-type": "application/json" })
          .end(JSON.stringify(meter(100, 200)));
      } else {
        res.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("reads power flow and meter counters", async () => {
    const r = await new FroniusSource(host).read();
    expect(r).toEqual({
      pvW: 12000,
      gridW: -4500,
      loadW: 7500,
      pvTotalWh: 1_000_000,
      importTotalWh: 100,
      exportTotalWh: 200,
    });
  });

  it("treats the meter counters as optional", async () => {
    meterStatus = 500;
    const r = await new FroniusSource(host).read();
    expect([r.pvW, r.importTotalWh, r.exportTotalWh]).toEqual([12000, null, null]);
  });
});
