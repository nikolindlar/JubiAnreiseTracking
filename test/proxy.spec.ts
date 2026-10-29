import { afterEach, describe, expect, it } from "vitest";

import { Role } from "../src/auth/role.js";
import { UsersService } from "../src/auth/users.service.js";
import { login } from "./helpers/login.js";
import { createTestApp, type TestApp } from "./helpers/test-app.js";

/** Behind Caddy (ANREISE_TRUST_PROXY): every request arrives from 127.0.0.1, the client is in X-Forwarded-*. */
describe("reverse proxy", () => {
  let t: TestApp | undefined;
  afterEach(() => t?.close());

  async function failedLogins(
    app: TestApp,
    forwardedFor: string,
    attempts: number,
  ): Promise<number> {
    let status = 0;
    for (let i = 0; i < attempts; i++) {
      const res = await app.inject({
        method: "POST",
        url: "/login",
        headers: { "x-forwarded-for": forwardedFor },
        payload: { username: "nobody", password: "wrong" },
      });
      status = res.statusCode;
    }
    return status;
  }

  it("rate-limits logins per client, not per proxy", async () => {
    t = await createTestApp({ trustProxy: "127.0.0.1", rateLimit: true });
    expect(await failedLogins(t, "198.51.100.1", 11)).toBe(429);
    // Another client behind the same proxy is not affected
    expect(await failedLogins(t, "198.51.100.2", 1)).not.toBe(429);
  });

  it("ignores X-Forwarded-For without a trusted proxy", async () => {
    t = await createTestApp({ rateLimit: true });
    await failedLogins(t, "198.51.100.1", 11);
    expect(await failedLogins(t, "198.51.100.2", 1)).toBe(429);
  });

  it("builds the signup link with the scheme and host the browser used", async () => {
    t = await createTestApp({ trustProxy: "127.0.0.1" });
    await t.app
      .get(UsersService)
      .create({
        username: "admin",
        password: "admin-secret",
        roles: [Role.Admin],
        now: t.clock.instant().toString(),
      });
    const cookies = await login(t, "admin", "admin-secret");
    const page = await t.inject({
      method: "GET",
      url: "/admin",
      cookies,
      headers: { "x-forwarded-proto": "https", "x-forwarded-host": "co2.example.org" },
    });
    expect(page.body).toMatch(/https:\/\/co2\.example\.org\/signup\/[\w-]+/);
  });
});
