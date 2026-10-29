import { integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * Column names stay exactly as the Flask app created them (snake_case), so a
 * production anreise.sqlite3 is taken over in place. Only the JS-side
 * properties are camelCase.
 */

export const employees = sqliteTable('employees', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  /** Round-trip distance (there + back) in km. */
  distanceKm: real('distance_km').notNull().default(0),
  active: integer('active').notNull().default(1),
  /** Timestamp of self-signup, empty string = added by an admin. */
  selfAdded: text('self_added').notNull().default(''),
});

export const modes = sqliteTable('modes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  label: text('label').notNull(),
  icon: text('icon').notNull().default(''),
  /** g CO2e per passenger-kilometre. */
  factorG: real('factor_g').notNull(),
  source: text('source').notNull().default(''),
  sort: integer('sort').notNull().default(0),
  active: integer('active').notNull().default(1),
  /** The comparison value ("everyone by car"); exactly one mode should be marked. */
  isBaseline: integer('is_baseline').notNull().default(0),
  /** Counts as climate-friendly. */
  isGreen: integer('is_green').notNull().default(0),
  /** Human-powered (on foot, bike). */
  isHuman: integer('is_human').notNull().default(0),
});

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const meals = sqliteTable('meals', {
  /** YYYY-MM-DD */
  day: text('day').primaryKey(),
  arrivals: integer('arrivals').notNull().default(0),
  departures: integer('departures').notNull().default(0),
  breakfast: integer('breakfast').notNull().default(0),
  /** Lunch eaten on site. */
  lunch: integer('lunch').notNull().default(0),
  /** Packed lunches. */
  packs: integer('packs').notNull().default(0),
  coffee: integer('coffee').notNull().default(0),
  cake: integer('cake').notNull().default(0),
  dinner: integer('dinner').notNull().default(0),
  /** Evening snack ("Brotzeit"). */
  snack: integer('snack').notNull().default(0),
});

export const mealImports = sqliteTable('meal_imports', {
  /** YYYY-MM */
  month: text('month').primaryKey(),
  filename: text('filename').notNull().default(''),
  importedAt: text('imported_at').notNull(),
  /** Timestamp of the last manual correction, empty = never corrected. */
  correctedAt: text('corrected_at').notNull().default(''),
});

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  username: text('username').notNull().unique(),
  displayName: text('display_name').notNull().default(''),
  passwordHash: text('password_hash').notNull(),
  active: integer('active').notNull().default(1),
  createdAt: text('created_at').notNull(),
  lastLoginAt: text('last_login_at').notNull().default(''),
});

export const userRoles = sqliteTable(
  'user_roles',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    role: text('role').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.role] })],
);

export const sessions = sqliteTable('sessions', {
  /** SHA-256 of the session id; the raw id is never stored. */
  idHash: text('id_hash').primaryKey(),
  userId: integer('user_id').references(() => users.id),
  /** Serialized session data (express-session shape). */
  data: text('data').notNull(),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
  deviceLabel: text('device_label').notNull().default(''),
});

export const auditLog = sqliteTable('audit_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  at: text('at').notNull(),
  userId: integer('user_id').references(() => users.id),
  action: text('action').notNull(),
  details: text('details').notNull().default(''),
});

/** Booking idempotency only: a random client-chosen id and the day, nothing else. */
export const arrivalReceipts = sqliteTable('arrival_receipts', {
  id: text('id').primaryKey(),
  day: text('day').notNull(),
});

export const dailyTotals = sqliteTable(
  'daily_totals',
  {
    /** YYYY-MM-DD */
    day: text('day').notNull(),
    modeId: integer('mode_id')
      .notNull()
      .references(() => modes.id),
    trips: integer('trips').notNull().default(0),
    km: real('km').notNull().default(0),
    /** CO2e fixed with the factor at booking time; a later factor change never rewrites history. */
    co2G: real('co2_g').notNull().default(0),
    baselineG: real('baseline_g').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.day, table.modeId] })],
);

export const pvDaily = sqliteTable('pv_daily', {
  /** YYYY-MM-DD, local day in ANREISE_TIMEZONE */
  day: text('day').primaryKey(),
  pvWh: real('pv_wh').notNull().default(0),
  importWh: real('import_wh').notNull().default(0),
  exportWh: real('export_wh').notNull().default(0),
  peakW: real('peak_w').notNull().default(0),
});

export const pvSamples = sqliteTable('pv_samples', {
  /** Epoch seconds */
  ts: integer('ts').primaryKey(),
  pvW: real('pv_w'),
  loadW: real('load_w'),
  /** + from the grid, - into the grid */
  gridW: real('grid_w'),
});

/** The last poll (single row, id = 1), so counting continues after a restart. */
export const pvState = sqliteTable('pv_state', {
  id: integer('id').primaryKey(),
  ts: integer('ts'),
  pvW: real('pv_w'),
  gridW: real('grid_w'),
  pvTotalWh: real('pv_total_wh'),
  importTotalWh: real('import_total_wh'),
  exportTotalWh: real('export_total_wh'),
});
