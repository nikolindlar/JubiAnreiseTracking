import { Controller, Get } from "@nestjs/common";
import type { Session } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { Public } from "../src/auth/public.decorator.js";
import { RequirePermissions } from "../src/auth/require-permissions.decorator.js";
import { Permission, Role } from "../src/auth/role.js";
import { SqliteSessionStore } from "../src/auth/session-store.js";
import { UsersService } from "../src/auth/users.service.js";
import { ResponseSchema } from "../src/common/validation/response-schema.decorator.js";
import { DatabaseService } from "../src/database/database.service.js";
import { createTestApp, type TestApp } from "./helpers/test-app.js";

@Controller("api/test-auth")
class PermissionTestController {
  @Get("export-only")
  @RequirePermissions(Permission.ExportRead)
  @ResponseSchema(z.strictObject({ ok: z.boolean() }))
  exportOnly() {
    return { ok: true };
  }

  @Get("public")
  @Public()
  @ResponseSchema(z.strictObject({ ok: z.boolean() }))
  publicRoute() {
    return { ok: true };
  }
}

/** Not under /api/, so the guard's unauthenticated path is "redirect", not "401 JSON". */
@Controller("test-auth-page")
class ProtectedPageController {
  @Get()
  @RequirePermissions(Permission.ExportRead)
  @ResponseSchema(z.strictObject({ ok: z.boolean() }))
  page() {
    return { ok: true };
  }
}

type InjectResponse = Awaited<ReturnType<TestApp["inject"]>>;

function sessionCookie(res: InjectResponse): string {
  const raw = res.headers["set-cookie"];
  const cookies = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return cookies.map((c) => c.split(";")[0]).join("; ");
}

describe("auth", () => {
  let t: TestApp;
  let users: UsersService;

  beforeAll(async () => {
    t = await createTestApp({ controllers: [PermissionTestController, ProtectedPageController] });
    users = t.app.get(UsersService);
    await users.create({
      username: "admin",
      password: "admin-secret",
      roles: [Role.Admin],
      now: t.clock.instant().toString(),
    });
    await users.create({
      username: "housekeeper",
      password: "house-secret",
      roles: [Role.Housekeeping],
      now: t.clock.instant().toString(),
    });
    await users.create({
      username: "tablet-1",
      password: "tablet-secret",
      roles: [Role.Kiosk],
      now: t.clock.instant().toString(),
    });
  });
  afterAll(() => t.close());

  async function csrfAndCookie(): Promise<{ csrf: string; cookie: string }> {
    const res = await t.inject({ method: "GET", url: "/login" });
    const match = /name="_csrf" value="([^"]*)"/.exec(res.body);
    return { csrf: match?.[1] ?? "", cookie: sessionCookie(res) };
  }

  async function loginAs(
    username: string,
    password: string,
  ): Promise<{ cookie: string; res: InjectResponse }> {
    const { csrf, cookie } = await csrfAndCookie();
    const res = await t.inject({
      method: "POST",
      url: "/login",
      cookies: Object.fromEntries(
        cookie.split("; ").map((part) => part.split("=") as [string, string]),
      ),
      payload: { username, password, _csrf: csrf },
    });
    return { cookie: sessionCookie(res) || cookie, res };
  }

  it("renders the login page publicly with a csrf token", async () => {
    const res = await t.inject({ method: "GET", url: "/login" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('name="_csrf"');
  });

  it("redirects an unauthenticated HTML request to /login with next", async () => {
    const res = await t.inject({ method: "GET", url: "/test-auth-page" });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("/login?next=%2Ftest-auth-page");
  });

  it("answers an unauthenticated API request with 401 JSON", async () => {
    const res = await t.inject({ method: "GET", url: "/api/test-auth/export-only" });
    expect(res.json()).toEqual({
      statusCode: 401,
      code: "unauthorized",
      message: "Bitte zuerst anmelden.",
    });
  });

  it("allows a @Public() route without login", async () => {
    const res = await t.inject({ method: "GET", url: "/api/test-auth/public" });
    expect(res.statusCode).toBe(200);
  });

  it("rejects a login POST from another origin", async () => {
    const { csrf, cookie } = await csrfAndCookie();
    const res = await t.inject({
      method: "POST",
      url: "/login",
      cookies: Object.fromEntries(
        cookie.split("; ").map((part) => part.split("=") as [string, string]),
      ),
      // No Sec-Fetch-Site (plain HTTP, not localhost): Origin is compared with Host
      headers: { origin: "https://evil.example" },
      payload: { username: "admin", password: "admin-secret", _csrf: csrf },
    });
    expect(res.statusCode).toBe(403);
  });

  it("rejects a wrong password with a generic message", async () => {
    const { res } = await loginAs("admin", "wrong-password");
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toContain("/login?error=1");
  });

  it("rejects an unknown username with the same generic message", async () => {
    const { res } = await loginAs("nobody", "whatever");
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toContain("/login?error=1");
  });

  it("logs an admin in and grants export:read", async () => {
    const { cookie, res } = await loginAs("admin", "admin-secret");
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("/admin");
    const api = await t.inject({
      method: "GET",
      url: "/api/test-auth/export-only",
      cookies: Object.fromEntries(
        cookie.split("; ").map((part) => part.split("=") as [string, string]),
      ),
    });
    expect(api.statusCode).toBe(200);
  });

  it("logs a housekeeper in without export:read (403)", async () => {
    const { cookie, res } = await loginAs("housekeeper", "house-secret");
    expect(res.headers.location).toBe("/admin");
    const api = await t.inject({
      method: "GET",
      url: "/api/test-auth/export-only",
      cookies: Object.fromEntries(
        cookie.split("; ").map((part) => part.split("=") as [string, string]),
      ),
    });
    expect(api.statusCode).toBe(403);
  });

  it("sends a kiosk account to /kiosk", async () => {
    const { res } = await loginAs("tablet-1", "tablet-secret");
    expect(res.headers.location).toBe("/kiosk");
  });

  it("logs out and revokes the session", async () => {
    const { csrf, cookie } = await csrfAndCookie();
    const loginRes = await t.inject({
      method: "POST",
      url: "/login",
      cookies: Object.fromEntries(
        cookie.split("; ").map((part) => part.split("=") as [string, string]),
      ),
      payload: { username: "admin", password: "admin-secret", _csrf: csrf },
    });
    const authedCookie = sessionCookie(loginRes) || cookie;
    const authedCookies = Object.fromEntries(
      authedCookie.split("; ").map((part) => part.split("=") as [string, string]),
    );

    const beforeLogout = await t.inject({
      method: "GET",
      url: "/api/test-auth/export-only",
      cookies: authedCookies,
    });
    expect(beforeLogout.statusCode).toBe(200);

    const loginPage = await t.inject({ method: "GET", url: "/login", cookies: authedCookies });
    const csrf2 = /name="_csrf" value="([^"]*)"/.exec(loginPage.body)?.[1] ?? "";
    await t.inject({
      method: "POST",
      url: "/logout",
      cookies: authedCookies,
      payload: { _csrf: csrf2 },
    });

    const afterLogout = await t.inject({
      method: "GET",
      url: "/api/test-auth/export-only",
      cookies: authedCookies,
    });
    expect(afterLogout.statusCode).toBe(401);
  });
});

describe("auth: session lifetimes", () => {
  let t: TestApp;

  afterEach(() => t.close());

  async function login(username: string, password: string): Promise<Record<string, string>> {
    const loginPage = await t.inject({ method: "GET", url: "/login" });
    const csrf = /name="_csrf" value="([^"]*)"/.exec(loginPage.body)?.[1] ?? "";
    const cookie = sessionCookie(loginPage);
    const cookies = Object.fromEntries(
      cookie.split("; ").map((part) => part.split("=") as [string, string]),
    );
    const res = await t.inject({
      method: "POST",
      url: "/login",
      cookies,
      payload: { username, password, _csrf: csrf },
    });
    const after = sessionCookie(res) || cookie;
    return Object.fromEntries(after.split("; ").map((part) => part.split("=") as [string, string]));
  }

  it("expires an idle admin session after 12 hours but keeps a kiosk session alive that long", async () => {
    t = await createTestApp({ controllers: [PermissionTestController] });
    const users = t.app.get(UsersService);
    await users.create({
      username: "admin2",
      password: "admin-secret",
      roles: [Role.Admin],
      now: t.clock.instant().toString(),
    });
    await users.create({
      username: "tablet-2",
      password: "tablet-secret",
      roles: [Role.Kiosk],
      now: t.clock.instant().toString(),
    });

    const adminCookies = await login("admin2", "admin-secret");
    const kioskCookies = await login("tablet-2", "tablet-secret");

    t.clock.advance({ hours: 13 });

    const adminAfter = await t.inject({
      method: "GET",
      url: "/api/test-auth/export-only",
      cookies: adminCookies,
    });
    expect(adminAfter.statusCode).toBe(401);

    const kioskAfter = await t.inject({
      method: "GET",
      url: "/api/test-auth/public",
      cookies: kioskCookies,
    });
    expect(kioskAfter.statusCode).toBe(200);
  });

  it("ends an admin session 12 hours after login, even while it is in use", async () => {
    t = await createTestApp({ controllers: [PermissionTestController] });
    const users = t.app.get(UsersService);
    await users.create({
      username: "admin3",
      password: "admin-secret",
      roles: [Role.Admin],
      now: t.clock.instant().toString(),
    });
    const cookies = await login("admin3", "admin-secret");

    t.clock.advance({ hours: 10 });
    expect(
      (await t.inject({ method: "GET", url: "/api/test-auth/export-only", cookies })).statusCode,
    ).toBe(200);
    t.clock.advance({ hours: 2, minutes: 30 });
    expect(
      (await t.inject({ method: "GET", url: "/api/test-auth/export-only", cookies })).statusCode,
    ).toBe(401);
  });

  it("keeps a kiosk session alive while it is used within the window (sliding expiry)", async () => {
    t = await createTestApp();
    await t.app
      .get(UsersService)
      .create({
        username: "tablet-4",
        password: "tablet-secret",
        roles: [Role.Kiosk],
        now: t.clock.instant().toString(),
      });
    const cookies = await login("tablet-4", "tablet-secret");

    for (let i = 0; i < 3; i++) {
      t.clock.advance({ hours: 300 * 24 });
      expect((await t.inject({ method: "GET", url: "/kiosk", cookies })).statusCode).toBe(200);
    }
  });

  it("gives an account with kiosk and admin roles the short admin session", async () => {
    t = await createTestApp();
    await t.app
      .get(UsersService)
      .create({
        username: "both",
        password: "both-secret",
        roles: [Role.Kiosk, Role.Admin],
        now: t.clock.instant().toString(),
      });
    const cookies = await login("both", "both-secret");

    t.clock.advance({ hours: 13 });
    expect((await t.inject({ method: "GET", url: "/kiosk", cookies })).statusCode).toBe(302);
  });
});

describe("auth: redirect target", () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ controllers: [PermissionTestController] });
    await t.app
      .get(UsersService)
      .create({
        username: "admin4",
        password: "admin-secret",
        roles: [Role.Admin],
        now: t.clock.instant().toString(),
      });
  });
  afterAll(() => t.close());

  it("returns to the originally requested page after login", async () => {
    const loginPage = await t.inject({
      method: "GET",
      url: "/login?next=%2Fapi%2Ftest-auth%2Fexport-only",
    });
    const csrf = /name="_csrf" value="([^"]*)"/.exec(loginPage.body)?.[1] ?? "";
    const cookie = sessionCookie(loginPage);
    const res = await t.inject({
      method: "POST",
      url: "/login",
      cookies: Object.fromEntries(
        cookie.split("; ").map((part) => part.split("=") as [string, string]),
      ),
      payload: {
        username: "admin4",
        password: "admin-secret",
        _csrf: csrf,
        next: "/api/test-auth/export-only",
      },
    });
    expect(res.headers.location).toBe("/api/test-auth/export-only");
  });

  // Browsers read "/\x" and "/<tab>/x" as "//x", a different host
  it.each([
    "https://evil.example/phish",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "/\\/evil.example",
  ])('ignores the off-site "next" %j to prevent an open redirect', async (next) => {
    const loginPage = await t.inject({ method: "GET", url: "/login" });
    const csrf = /name="_csrf" value="([^"]*)"/.exec(loginPage.body)?.[1] ?? "";
    const cookie = sessionCookie(loginPage);
    const res = await t.inject({
      method: "POST",
      url: "/login",
      cookies: Object.fromEntries(
        cookie.split("; ").map((part) => part.split("=") as [string, string]),
      ),
      payload: { username: "admin4", password: "admin-secret", _csrf: csrf, next },
    });
    expect(res.headers.location).toBe("/admin");
  });
});

describe("auth: session store", () => {
  let t: TestApp;
  let store: SqliteSessionStore;

  beforeAll(async () => {
    t = await createTestApp();
    store = t.app.get(SqliteSessionStore);
  });
  afterAll(() => t.close());

  // No userId: sessions.user_id references users, and these tests need no account
  function session(generation: string, deviceLabel = ""): Session {
    return {
      deviceLabel,
      cookie: { originalMaxAge: 60_000 },
      __fastifySessionMetadata: { generation },
    } as unknown as Session;
  }

  function compareAndSet(
    storeId: string,
    expectedGeneration: string,
    data: Session,
  ): Promise<unknown> {
    return new Promise((resolve) =>
      store.compareAndSet(storeId, expectedGeneration, data, (error) => resolve(error)),
    );
  }

  function exists(storeId: string): Promise<boolean> {
    return new Promise((resolve) => store.get(storeId, (_error, data) => resolve(Boolean(data))));
  }

  it("does not bring back a session that was destroyed while a request was in flight", async () => {
    await new Promise((resolve) => store.set("s1", session("s1"), resolve));
    await new Promise((resolve) => store.destroy("s1", resolve));

    expect(await compareAndSet("s1", "s1", session("s1"))).toMatchObject({ code: "ENOENT" });
    expect(await exists("s1")).toBe(false);
  });

  it("refuses to overwrite a session that was regenerated in the meantime", async () => {
    await new Promise((resolve) => store.set("s2", session("gen-2"), resolve));

    expect(await compareAndSet("s2", "gen-1", session("gen-1", "stale request"))).toMatchObject({
      code: "ENOENT",
    });
    expect(await compareAndSet("s2", "gen-2", session("gen-2"))).toBeUndefined();
  });
});

describe("auth: survives a server restart", () => {
  it("keeps a device logged in when the app restarts but the database does not", async () => {
    const database = new DatabaseService(":memory:");
    const first = await createTestApp({ controllers: [PermissionTestController], database });
    await first.app
      .get(UsersService)
      .create({
        username: "tablet-3",
        password: "tablet-secret",
        roles: [Role.Kiosk],
        now: first.clock.instant().toString(),
      });

    const loginPage = await first.inject({ method: "GET", url: "/login" });
    const csrf = /name="_csrf" value="([^"]*)"/.exec(loginPage.body)?.[1] ?? "";
    const cookie = sessionCookie(loginPage);
    const loginRes = await first.inject({
      method: "POST",
      url: "/login",
      cookies: Object.fromEntries(
        cookie.split("; ").map((part) => part.split("=") as [string, string]),
      ),
      payload: { username: "tablet-3", password: "tablet-secret", _csrf: csrf },
    });
    const cookies = Object.fromEntries(
      (sessionCookie(loginRes) || cookie)
        .split("; ")
        .map((part) => part.split("=") as [string, string]),
    );
    // Deliberately not closing `first`: closing it would close the shared database too (see test-app.ts)

    const second = await createTestApp({
      controllers: [PermissionTestController],
      database,
      clock: first.clock,
    });
    try {
      const res = await second.inject({ method: "GET", url: "/api/test-auth/public", cookies });
      expect(res.statusCode).toBe(200);
      expect(second.app.get(UsersService).findByUsername("tablet-3")?.lastLoginAt).not.toBe("");
    } finally {
      await second.close();
    }
  });
});

describe("auth: login rate limiting", () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ rateLimit: true });
    await t.app
      .get(UsersService)
      .create({
        username: "admin5",
        password: "admin-secret",
        roles: [Role.Admin],
        now: t.clock.instant().toString(),
      });
  });
  afterAll(() => t.close());

  it("throttles repeated login attempts from the same source", async () => {
    const loginPage = await t.inject({ method: "GET", url: "/login" });
    const csrf = /name="_csrf" value="([^"]*)"/.exec(loginPage.body)?.[1] ?? "";
    const cookie = sessionCookie(loginPage);
    const cookies = Object.fromEntries(
      cookie.split("; ").map((part) => part.split("=") as [string, string]),
    );

    let last;
    for (let i = 0; i < 11; i++) {
      last = await t.inject({
        method: "POST",
        url: "/login",
        cookies,
        payload: { username: "admin5", password: "wrong", _csrf: csrf },
      });
    }
    expect(last?.statusCode).toBe(429);
  });
});
