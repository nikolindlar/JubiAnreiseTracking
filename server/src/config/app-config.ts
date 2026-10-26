import { z } from 'zod';

function isTimeZone(value: string): boolean {
  try {
    Temporal.PlainDate.from('2000-01-01').toZonedDateTime(value);
    return true;
  } catch {
    return false;
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  ANREISE_HOST: z.string().min(1).default('0.0.0.0'),
  ANREISE_PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  ANREISE_TIMEZONE: z.string().refine(isTimeZone, 'Unknown IANA time zone').default('Europe/Berlin'),
  ANREISE_DB: z.string().min(1).default('anreise.sqlite3'),
});

export interface AppConfig {
  readonly production: boolean;
  readonly host: string;
  readonly port: number;
  /** IANA time zone that decides which calendar day "today" is. */
  readonly timeZone: string;
  /** SQLite file path, or ":memory:"; relative paths resolve against the current working directory. */
  readonly dbPath: string;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`);
  }
  const values = result.data;
  return {
    production: values.NODE_ENV === 'production',
    host: values.ANREISE_HOST,
    port: values.ANREISE_PORT,
    timeZone: values.ANREISE_TIMEZONE,
    dbPath: values.ANREISE_DB,
  };
}
