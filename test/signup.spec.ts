import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DatabaseService } from "../src/database/database.service.js";
import { SettingsService } from "../src/settings/settings.service.js";
import { createTestApp, type TestApp } from "./helpers/test-app.js";

function tokenOf(t: TestApp): string {
  return t.app.get(SettingsService).get().signupToken;
}

describe("signup", () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await createTestApp();
  });
  afterEach(() => t.close());

  it("renders the form for a valid token", async () => {
    const res = await t.inject({ method: "GET", url: `/signup/${tokenOf(t)}` });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("Für die Anreise eintragen");
  });

  it("answers 404 for a wrong or missing token", async () => {
    expect((await t.inject({ method: "GET", url: "/signup/wrong-token" })).statusCode).toBe(404);
    expect((await t.inject({ method: "GET", url: "/signup/" })).statusCode).toBe(404);
  });

  it("creates a self-added employee and redirects to the done state, without needing a login or csrf token", async () => {
    const res = await t.inject({
      method: "POST",
      url: `/signup/${tokenOf(t)}`,
      payload: { name: "Petra Neu", distanceKm: "24" },
    });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`/signup/${tokenOf(t)}?done=Petra%20Neu`);

    const row = t.app
      .get(DatabaseService)
      .sqlite.prepare("SELECT * FROM employees WHERE name = ?")
      .get("Petra Neu") as {
      distance_km: number;
      active: number;
      self_added: string;
    };
    expect(row.distance_km).toBe(24);
    expect(row.active).toBe(1);
    expect(row.self_added).not.toBe("");
  });

  it("shows the done confirmation page for ?done=name", async () => {
    const res = await t.inject({
      method: "GET",
      url: `/signup/${tokenOf(t)}?done=${encodeURIComponent("Petra Neu")}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("Petra Neu");
  });

  it("rejects an empty name, a too-long name, and an out-of-range distance with an inline error (not a 400)", async () => {
    const empty = await t.inject({
      method: "POST",
      url: `/signup/${tokenOf(t)}`,
      payload: { name: "", distanceKm: "10" },
    });
    expect(empty.statusCode).toBe(200);
    expect(empty.body).toContain("Bitte einen Namen eingeben.");

    const tooLong = await t.inject({
      method: "POST",
      url: `/signup/${tokenOf(t)}`,
      payload: { name: "X".repeat(50), distanceKm: "10" },
    });
    expect(tooLong.body).toContain("höchstens 30 Zeichen");

    const badDistance = await t.inject({
      method: "POST",
      url: `/signup/${tokenOf(t)}`,
      payload: { name: "Jemand", distanceKm: "0" },
    });
    expect(badDistance.body).toContain("zwischen 0 und 400 km");
  });

  it("rejects a name that already exists, case-insensitively", async () => {
    await t.inject({
      method: "POST",
      url: `/signup/${tokenOf(t)}`,
      payload: { name: "Niko", distanceKm: "10" },
    });
    const res = await t.inject({
      method: "POST",
      url: `/signup/${tokenOf(t)}`,
      payload: { name: "NIKO", distanceKm: "10" },
    });
    expect(res.body).toContain("gibt es schon");
  });

  it("never stores which transport mode was used, and never links back to a session - just name and distance", async () => {
    await t.inject({
      method: "POST",
      url: `/signup/${tokenOf(t)}`,
      payload: { name: "Anonymous Walker", distanceKm: "5" },
    });
    const columns = t.app
      .get(DatabaseService)
      .sqlite.prepare("PRAGMA table_info(employees)")
      .all() as { name: string }[];
    expect(columns.map((c) => c.name).sort()).toEqual([
      "active",
      "distance_km",
      "id",
      "name",
      "self_added",
    ]);
  });

  it("redirects the legacy German path, translating ?fertig to ?done", async () => {
    const token = tokenOf(t);
    const plain = await t.inject({ method: "GET", url: `/eintragen/${token}` });
    expect(plain.statusCode).toBe(302);
    expect(plain.headers.location).toBe(`/signup/${token}`);

    const withQuery = await t.inject({ method: "GET", url: `/eintragen/${token}?fertig=Peter` });
    expect(withQuery.headers.location).toBe(`/signup/${token}?done=Peter`);
  });

  it("stops working once an admin renews the token", async () => {
    const oldToken = tokenOf(t);
    t.app.get(SettingsService).renewSignupToken();
    expect((await t.inject({ method: "GET", url: `/signup/${oldToken}` })).statusCode).toBe(404);
    expect((await t.inject({ method: "GET", url: `/signup/${tokenOf(t)}` })).statusCode).toBe(200);
  });
});
