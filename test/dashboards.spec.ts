import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { rotationPages, screenContext } from "../src/dashboards/rotation.js";
import { SettingsService } from "../src/settings/settings.service.js";
import { createTestApp, type TestApp } from "./helpers/test-app.js";

describe("dashboards: rotation logic", () => {
  it("only includes PV once a source is configured", () => {
    expect(rotationPages({ pvSource: "" })).toEqual(["commute", "meals"]);
    expect(rotationPages({ pvSource: "fronius" })).toEqual(["commute", "meals", "pv"]);
  });

  it("cycles to the next page in order", () => {
    const settings = { pvSource: "fronius", screenRotationSeconds: 30 };
    expect(screenContext("commute", settings, true)).toEqual({
      rotateSeconds: 30,
      nextPage: "meals",
      nextUrl: "/dashboard/meals?reception=1",
    });
    expect(screenContext("meals", settings, true)).toEqual({
      rotateSeconds: 30,
      nextPage: "pv",
      nextUrl: "/dashboard/pv?reception=1",
    });
    expect(screenContext("pv", settings, true)).toEqual({
      rotateSeconds: 30,
      nextPage: "commute",
      nextUrl: "/dashboard/commute?reception=1",
    });
  });

  it("skips PV and still finds a next page when it has no source configured", () => {
    const next = screenContext("meals", { pvSource: "", screenRotationSeconds: 30 }, true);
    expect(next.nextPage).toBe("commute");
  });

  it("still resolves a next page for a page outside the configured rotation (e.g. PV reached directly)", () => {
    const next = screenContext("pv", { pvSource: "", screenRotationSeconds: 30 }, true);
    expect(next.nextPage).toBe("commute");
  });

  it("only counts down when the page was opened for reception, and never negative", () => {
    const settings = { pvSource: "", screenRotationSeconds: -5 };
    expect(screenContext("commute", settings, false).rotateSeconds).toBe(0);
    expect(screenContext("commute", settings, true).rotateSeconds).toBe(0);
  });
});

describe("dashboards: pages and redirects", () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await createTestApp();
  });
  afterEach(() => t.close());

  it('redirects "/" and the legacy German paths to their new path, keeping the query string', async () => {
    expect((await t.inject({ method: "GET", url: "/" })).headers.location).toBe(
      "/dashboard/commute",
    );
    expect((await t.inject({ method: "GET", url: "/?empfang=1" })).headers.location).toBe(
      "/dashboard/commute?empfang=1",
    );
    const anreise = await t.inject({ method: "GET", url: "/dashboard/anreise" });
    expect(anreise.statusCode).toBe(301);
    expect(anreise.headers.location).toBe("/dashboard/commute");
    const verpflegung = await t.inject({ method: "GET", url: "/dashboard/verpflegung" });
    expect(verpflegung.statusCode).toBe(301);
    expect(verpflegung.headers.location).toBe("/dashboard/meals");
    const ernaehrung = await t.inject({ method: "GET", url: "/ernaehrung" });
    expect(ernaehrung.statusCode).toBe(301);
    expect(ernaehrung.headers.location).toBe("/dashboard/meals");
  });

  it("redirects the legacy commute API path", async () => {
    const res = await t.inject({ method: "GET", url: "/api/dashboard/anreise" });
    expect(res.statusCode).toBe(301);
    expect(res.headers.location).toBe("/api/dashboard/commute");
  });

  it("serves all three dashboard pages publicly", async () => {
    for (const [url, text] of [
      ["/dashboard/commute", "CO₂ unserer Anreise"],
      ["/dashboard/meals", "CO₂ unserer Verpflegung"],
      ["/dashboard/pv", "Sonnenstrom von unserem Dach"],
    ] as const) {
      const res = await t.inject({ method: "GET", url });
      expect(res.statusCode, url).toBe(200);
      expect(res.body, url).toContain(text);
    }
  });

  it("shows no rotation countdown without ?reception, and shows one with it", async () => {
    t.app.get(SettingsService).set({ screenRotationSeconds: 45 });
    const plain = await t.inject({ method: "GET", url: "/dashboard/commute" });
    expect(plain.body).not.toContain("rotate-left");

    const reception = await t.inject({ method: "GET", url: "/dashboard/commute?reception=1" });
    expect(reception.body).toContain("rotate-left");
    expect(reception.body).toContain("45");
    // next in rotation is meals (pv has no source configured)
    expect(reception.body).toContain("Gleich: Verpflegung");
    expect(reception.body).toContain("/dashboard/meals?reception=1");
  });

  it("also accepts the legacy ?empfang flag for the rotation countdown", async () => {
    t.app.get(SettingsService).set({ screenRotationSeconds: 10 });
    const res = await t.inject({ method: "GET", url: "/dashboard/commute?empfang=1" });
    expect(res.body).toContain("rotate-left");
  });

  it("includes the PV dashboard in the rotation once a PV source is configured", async () => {
    t.app.get(SettingsService).set({ screenRotationSeconds: 30, pvSource: "fronius" });
    const res = await t.inject({ method: "GET", url: "/dashboard/meals?reception=1" });
    expect(res.body).toContain("Gleich: Sonnenstrom");
    expect(res.body).toContain("/dashboard/pv?reception=1");
  });
});
