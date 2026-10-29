import type { TestApp } from "./test-app.js";

type InjectResponse = Awaited<ReturnType<TestApp["inject"]>>;

export function sessionCookie(res: InjectResponse): string {
  const raw = res.headers["set-cookie"];
  const cookies = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return cookies.map((c) => c.split(";")[0]).join("; ");
}

function cookieHeader(cookie: string): Record<string, string> {
  return Object.fromEntries(cookie.split("; ").map((part) => part.split("=") as [string, string]));
}

/** Logs in as an existing user and returns the cookie header to send on subsequent requests. */
export async function login(
  t: TestApp,
  username: string,
  password: string,
): Promise<Record<string, string>> {
  const loginPage = await t.inject({ method: "GET", url: "/login" });
  const csrf = /name="_csrf" value="([^"]*)"/.exec(loginPage.body)?.[1] ?? "";
  const cookie = sessionCookie(loginPage);
  const res = await t.inject({
    method: "POST",
    url: "/login",
    cookies: cookieHeader(cookie),
    payload: { username, password, _csrf: csrf },
  });
  if (res.statusCode !== 302 || res.headers.location?.toString().includes("error=1")) {
    throw new Error(
      `login as "${username}" failed: ${res.statusCode} ${String(res.headers.location)}`,
    );
  }
  return cookieHeader(sessionCookie(res) || cookie);
}

/** A csrf token usable with the given (already authenticated) cookies, for fetch-style JSON APIs. */
export async function csrfFor(t: TestApp, cookies: Record<string, string>): Promise<string> {
  const res = await t.inject({ method: "GET", url: "/login", cookies });
  return /name="_csrf" value="([^"]*)"/.exec(res.body)?.[1] ?? "";
}
