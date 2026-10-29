import { randomBytes } from "node:crypto";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { z } from "zod";

function isTimeZone(value: string): boolean {
  try {
    Temporal.PlainDate.from("2000-01-01").toZonedDateTime(value);
    return true;
  } catch {
    return false;
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  ANREISE_HOST: z.string().min(1).default("0.0.0.0"),
  ANREISE_PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  ANREISE_TIMEZONE: z
    .string()
    .refine(isTimeZone, "Unknown IANA time zone")
    .default("Europe/Berlin"),
  ANREISE_DB: z.string().min(1).default("anreise.sqlite3"),
  ANREISE_SESSION_SECRET: z.string().min(32).optional(),
  ANREISE_ADMIN_USERNAME: z.string().min(1).default("admin"),
  ANREISE_ADMIN_PASSWORD: z.string().default(""),
  ANREISE_PV_COLLECTOR: z.enum(["0", "1", "false", "true"]).default("1"),
  ANREISE_PV_INTERVAL_SECONDS: z.coerce.number().int().min(10).max(3600).default(60),
  ANREISE_TRUST_PROXY: z.string().trim().default(""),
});

export interface AppConfig {
  readonly production: boolean;
  readonly host: string;
  readonly port: number;
  /** IANA time zone that decides which calendar day "today" is. */
  readonly timeZone: string;
  /** SQLite file path, or ":memory:"; relative paths resolve against the current working directory. */
  readonly dbPath: string;
  /** Signs session cookies; at least 32 characters. */
  readonly sessionSecret: string;
  readonly adminUsername: string;
  /** Empty = do not bootstrap an admin user on first start (e.g. it was already created via the CLI). */
  readonly adminPassword: string;
  /** Poll the PV source in the background (never under NODE_ENV=test, like Flask's TESTING). */
  readonly pvCollector: boolean;
  readonly pvIntervalSeconds: number;
  /**
   * Reverse proxies whose X-Forwarded-For/-Proto are believed (Fastify's trustProxy: IPs or CIDRs,
   * comma-separated), false when the app is reached directly. Behind Caddy this decides the client IP
   * (login rate limit) and https (secure session cookie, links).
   */
  readonly trustProxy: string | false;
}

export const APP_CONFIG = Symbol("APP_CONFIG");

/**
 * A session secret next to the database, so tablets stay logged in across a
 * server restart (anreise/app.py's load_or_create_secret). Not used for
 * ":memory:", which has no "next to" to put a file.
 */
function loadOrCreateSecret(dbPath: string): string {
  if (dbPath === ":memory:") {
    return randomBytes(32).toString("hex");
  }
  const path = resolve(dirname(resolve(dbPath)), "secret_key");
  try {
    const key = readFileSync(path, "utf8").trim();
    if (key) {
      return key;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }
  const key = randomBytes(32).toString("hex");
  writeFileSync(path, key, "utf8");
  try {
    chmodSync(path, 0o600);
  } catch {
    // Not supported on all platforms (e.g. Windows); best effort only
  }
  return key;
}

export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`);
  }
  const values = result.data;
  return {
    production: values.NODE_ENV === "production",
    host: values.ANREISE_HOST,
    port: values.ANREISE_PORT,
    timeZone: values.ANREISE_TIMEZONE,
    dbPath: values.ANREISE_DB,
    sessionSecret: values.ANREISE_SESSION_SECRET ?? loadOrCreateSecret(values.ANREISE_DB),
    adminUsername: values.ANREISE_ADMIN_USERNAME,
    adminPassword: values.ANREISE_ADMIN_PASSWORD,
    pvCollector: values.NODE_ENV !== "test" && ["1", "true"].includes(values.ANREISE_PV_COLLECTOR),
    pvIntervalSeconds: values.ANREISE_PV_INTERVAL_SECONDS,
    trustProxy: values.ANREISE_TRUST_PROXY || false,
  };
}

/**
 * Only ANREISE_TRUST_PROXY, for the Fastify adapter, which is created before the Nest container
 * (and so before ConfigModule's loadConfig) exists.
 */
export function trustProxyFromEnv(env: Record<string, string | undefined>): string | false {
  return env.ANREISE_TRUST_PROXY?.trim() || false;
}
