# Reimplementation plan: NestJS 12 + Fastify

Goal: replace the Flask app with a NestJS 12 app on Fastify. Pages stay server-rendered, the UI moves to Bootstrap 6 (alpha), charts move to uPlot, and the two shared passwords become user accounts with roles. Functionality, the data model and **the privacy guarantees stay the same**. The existing SQLite database is taken over in place.

## 0. Ground rules

- **English in code, German in the UI.** All identifiers are English: role enum keys, variables, functions, classes, files, DB columns, settings keys, JSON fields, CSS classes, route paths. Every text a user sees comes from translation files (§4). For now the only locale is `de`.
- **Validation everywhere with Zod (Standard Schema).** Every request param, query and body, and every response, has a Zod schema (§5).
- **Temporal for all date and time logic.** No `Date` in the domain code. This needs **Node 26**, which is installed (v26.10.0, `typeof Temporal === "object"`).
- **No booking is ever lost or stored per person.** A booking is committed to disk before the tablet confirms it, and the tablet retries until the server has it (§7).

Versions checked on npm and locally (2026-10-10):

| Package | Version |
|---|---|
| `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-fastify` | 12.1.2 (Fastify 5.12) |
| `@fastify/view` | 12.0.1 |
| `nunjucks` | 3.2.4 |
| `zod` | 4.6.5 |
| `i18next` | 26.4.3 |
| `bootstrap` | 6.0.0-alpha.1 |
| `uplot` | 1.6.32 |
| `better-sqlite3` | 12.0.2 |
| `drizzle-orm` | 0.45.4 |
| `exceljs` | 4.4.0 |
| `@fastify/session` | 11.1.4 |
| `@node-rs/argon2` | 2.2.2 |
| `typescript` | 6.0.3 (pinned to `~6.0`; Temporal types via `lib: esnext` → `lib.esnext.temporal.d.ts`) |

Nest 12 ships Standard Schema support in `@nestjs/common`: `StandardSchemaValidationPipe`, `@Body({ schema })` / `@Param` / `@Query`, `StandardSchemaSerializerInterceptor`, and `@SerializeOptions({ schema })`.

---

## 1. What the current app does (scope to port)

| Area | Flask today | Notes for the port |
|---|---|---|
| Arrival capture (`/erfassung`) | Pick name → pick mode → 20 s undo, reloads every 15 min, notice text | Touch UI, long-lived tablet login |
| Booking API | `POST /api/anreise`, `POST /api/anreise/storno` | Adds to `daily_totals` and commits immediately. Undo tokens live in memory (30 s, no name) |
| Dashboards | `/dashboard/anreise`, `/verpflegung`, `/pv`. Each one polls `/api/dashboard/*` | `?empfang` turns on rotation and a countdown. PV only when `pv_source` is set |
| Admin (`/verwaltung`) | Employees, modes/factors/flags/baseline, settings, kiosk notice, PV settings, CSV export (`;`, decimal comma, BOM) | One long page with anchors |
| Meal plan | Upload xlsx → preview → confirm (replaces whole months) → correct individual days → delete | Parser finds rows by label; legacy template supported; weekday-based year detection |
| PV | Fronius Solar API v1 polled every 60 s, `demo` source, own daily sums from counter deltas, otherwise power integration | Background job, `pv_*` tables, keeps samples for 3 days |
| Comparisons | `vergleiche.py` (distances, muscle power, flights) | Static data, labels become translation keys |

**Invariants that must survive** (the Python tests encode them, see §11):
1. No individual bookings are stored. The employee ID is only used to look up the distance.
2. Today's values are hidden *everywhere* (totals, shares, trend, records, API) until `privacyMinTripsToday` is reached. This applies again after an undo.
3. CO₂ and baseline values are fixed when a trip is booked. Changing a factor later never rewrites history.
4. Undo tokens carry no name.
5. The DB schema stays compatible, so the live `anreise.sqlite3` can be taken over without data loss.

---

## 2. Target stack

| Concern | Choice | Why |
|---|---|---|
| Runtime | **Node 26**, ESM, **TypeScript 6** (`target`/`lib`: `esnext`) | Temporal is built into Node 26. TS 6 ships the Temporal types in `lib.esnext.temporal`. Move to TS 7 later as a separate step |
| Framework | NestJS 12, `@nestjs/platform-fastify` | As requested |
| Templates | `@fastify/view` + **Nunjucks**, `@Render()` | Nunjucks is Jinja-compatible, so the existing templates port almost 1:1 |
| i18n | `i18next` (+ `i18next-fs-backend`) wrapped in an own `I18nModule` | See §4. `nestjs-i18n` is skipped because it depends on `class-validator` |
| Validation | `zod` 4 + Nest `StandardSchemaValidationPipe` / `StandardSchemaSerializerInterceptor` | See §5 |
| CSS | Bootstrap 6 (alpha; prebuilt CSS + bundle JS), small `app.css` | No SCSS build. `data-bs-theme="dark"` on the reception screens |
| Charts | uPlot | See §8 |
| Static assets | `@fastify/static` serves `/static` and **vendored** `bootstrap`/`uplot` from `node_modules` | No CDN: tablets and the reception screen may have no internet |
| DB | SQLite via `better-sqlite3` + **Drizzle ORM** (TS schema, SQL migrations) | Synchronous and fast. Native module, built on the server if no prebuild fits |
| Sessions | `@fastify/cookie` + `@fastify/session` with an own **SQLite session store** | Server-side, so sessions can be revoked |
| CSRF | `@fastify/csrf-protection` (session-bound) | Hidden field in forms, header for `fetch` |
| Passwords | `@node-rs/argon2` (argon2id) | Prebuilt binaries, or built on the server |
| Uploads | `@fastify/multipart`, 5 MB limit | Meal plan xlsx |
| Excel | `exceljs` | Read sheets, hidden state, cell values |
| Scheduling | `@nestjs/schedule` (`@Interval`) | PV collector. Disabled in tests |
| Tests | Vitest + `app.inject()` | In-process HTTP tests |

---

## 3. Roles and access

Shared passwords are replaced by **user accounts** with **roles**. Roles map to **permissions**. Controllers check permissions, never roles.

```ts
export enum Role { Admin = 'admin', Housekeeping = 'housekeeping', Kiosk = 'kiosk' }
export enum Permission {
  ArrivalBook = 'arrival:book',
  EmployeesManage = 'employees:manage',
  ModesManage = 'modes:manage',
  SettingsManage = 'settings:manage',
  NoticeManage = 'notice:manage',
  PvManage = 'pv:manage',
  ExportRead = 'export:read',
  MealPlanManage = 'mealPlan:manage',
  UsersManage = 'users:manage',
}
```

| Role | UI name (de) | Meant for | Session lifetime |
|---|---|---|---|
| `admin` | Administration | Office / IT: everything | 12 h (sliding) |
| `housekeeping` | Hauswirtschaft | Maintains the meal plan only | 12 h |
| `kiosk` | Erfassung (Tablet) | **Device account**, one per tablet | 400 days, survives restarts |
| *(anonymous)* | – | Reception screen, anyone on the LAN | – |

| Permission | admin | housekeeping | kiosk | anonymous |
|---|:-:|:-:|:-:|:-:|
| Dashboards + `/api/dashboard/*` | ✓ | ✓ | ✓ | ✓ (**public**, no permission check) |
| `arrival:book` (incl. undo) | ✓ | | ✓ | |
| `employees:manage`, `modes:manage`, `settings:manage`, `notice:manage`, `pv:manage`, `export:read` | ✓ | | | |
| `mealPlan:manage` | ✓ | ✓ | | |
| `users:manage` | ✓ | | | |

### Implementation

- `@RequirePermissions(Permission.MealPlanManage)` decorator and a global `PermissionsGuard`. Routes without the decorator need a `@Public()` marker. Anything else is denied, so a forgotten decorator fails closed.
- Not logged in on an HTML route → redirect to `/login?next=…`. On `/api/*` → `401` (the kiosk JS shows the login prompt).
- Logged in without the permission → `403` page.
- One `/login` for everyone. After login, `kiosk` goes to `/kiosk`, everyone else goes to `/admin`. The admin page only shows the sections the user is allowed to see (housekeeping sees only the meal plan).
- **First start:** if the `users` table is empty, create an admin from `ANREISE_ADMIN_USER` / `ANREISE_ADMIN_PASSWORD`. Also provide a CLI command `pnpm user:create`.
- Rate limit on `POST /login` (`@fastify/rate-limit`). Constant-time checks. No user enumeration.
- Admin UI **Users**: create, edit roles, deactivate, reset password, list and revoke sessions per device.

### Privacy rules for accounts

- **Tablet accounts are devices, not people.** The person tapping a name is an *employee* (a data record), never a *user*. There is no link between `users` and `employees`.
- A booking never stores or logs the user or session together with the day and mode. Fastify request logging is off for `/api/arrivals*`, and request bodies are never logged.
- The optional audit log (admin actions: users, factors, imports) never includes bookings.

### New tables

```sql
users      (id, username UNIQUE, display_name, password_hash, active, created_at, last_login_at)
user_roles (user_id → users, role, PRIMARY KEY (user_id, role))
sessions   (id_hash PRIMARY KEY, user_id → users, data JSON, expires_at, created_at, device_label)
audit_log  (id, at, user_id, action, details)          -- optional, never bookings
arrival_receipts (id PRIMARY KEY, day)                -- §7, random client ID + date only
```

---

## 4. i18n by design (German only for now)

- **Locale files:** `locales/de/*.json`, split by area (`common`, `kiosk`, `dashboard`, `admin`, `mealPlan`, `pv`, `validation`, `errors`, `csv`). Keys are English and structured (`dashboard.commute.savedToday`).
- **`I18nService`:** wraps i18next. It exposes `t(key, params)` and locale-aware formatters built on `Intl`: `formatNumber`, `formatMass` (g / kg / t), `formatDate` (Temporal `toLocaleString`), and `decimalSeparator`.
- **Locale resolution:** a `LocaleResolver` returns `de` for now. It already has the hook for a later user setting or `Accept-Language`, plus a fallback language. Adding a language should only mean adding a folder.
- **Templates:** Nunjucks globals `t()`, `fmtNumber()`, `fmtDate()`, set per request with the resolved locale. Templates contain **no literal UI text**.
- **Client JS (kiosk, dashboards):** the page embeds only the keys it needs as `<script type="application/json" id="i18n">`. A tiny `t()` helper reads them. Number formatting in the browser also uses `Intl` with the page locale.
- **Validation and error messages:** Zod issues map to translation keys through a custom error map (`validation.*`). HTTP errors render translated pages or JSON with `{ code, message }`.
- **Locale-dependent output:** CSV headers and decimal separators, flash messages and page titles all come from `I18nService`.
- **Seed data:** default mode labels and sources are inserted in the instance locale at first start (from `locales/de/seed.json`). After that they are user data, edited in the admin UI, and not translated at runtime.
- **Domain input that is German by nature:** the meal-plan parser recognises German row labels ("Frühstück", "Mittagessen", …) and month and weekday names. These are input formats, not UI text. They live in `mealPlan/sheet-vocabulary.de.ts` behind an interface, so another template vocabulary could be added later.
- **Guard rail:** a lint/test that fails if a template contains text outside `t()`, and a test that every key used exists in `de`.

---

## 5. Zod (Standard Schema) validation

- Global `new StandardSchemaValidationPipe({ transform: true })`, custom `exceptionFactory` → translated 400 (JSON for `/api`, re-rendered form with field errors for HTML).
- Each controller argument declares its schema: `@Body({ schema: CreateEmployeeBody }) body: CreateEmployeeBody`, likewise `@Param` and `@Query`. Types come from `z.infer`, so there are no separate DTO classes.
- Global `StandardSchemaSerializerInterceptor`. Every JSON route has `@SerializeOptions({ schema: CommuteDashboardResponse })`. HTML routes validate their **view models** the same way, so templates get exactly the shape they expect.
- Reusable schema helpers in `common/schemas.ts`:
  - `plainDate`: `z.codec` between `YYYY-MM-DD` and `Temporal.PlainDate`
  - `yearMonth`: `z.codec` between `YYYY-MM` and `Temporal.PlainYearMonth` (meal-plan month keys)
  - `germanDecimal`: accepts `"12,5"` and `"12.5"` and clamps ≥ 0. This replaces `parse_float`
  - `checkbox`: form field present → `true`
  - `idParam`: positive integer
- HTML forms are parsed with `@fastify/formbody`. Multi-field forms such as the meal-plan correction grid use a schema with a key pattern (`<day>_<field>`).
- Response schemas are strict (`z.strictObject`), so a leaked field such as an employee ID fails in tests instead of reaching the client.

---

## 6. Temporal

- `ClockService` is the only place that reads the clock: `today(): Temporal.PlainDate` and `now(): Temporal.ZonedDateTime` in `Europe/Berlin` (configurable `ANREISE_TIMEZONE`). Tests override it to pin "today" to 2026-10-01.
- Days → `PlainDate`, month keys → `PlainYearMonth`, PV samples → `Instant` (stored as epoch seconds as today), session expiry → `Instant`, undo expiry → `Instant`.
- Date math (year start, previous year, months up to today, open months, weekday checks in the meal plan) uses `PlainDate.with/add/until/dayOfWeek/daysInMonth`.
- PV energy integration uses `Instant.until()` in seconds, with the existing max-gap rule.
- Lint rule: `no-restricted-globals: Date` in `src/` (except at library boundaries, e.g. exceljs cell values, which are converted at once).

---

## 7. Booking durability (no data loss on power failure)

Today the server already writes each booking to SQLite **before** answering. Only the undo token is in memory. The new version keeps that and closes the remaining gaps:

**Server side**
1. `POST /api/arrivals` writes the booking in **one transaction**, and only then answers `201`. SQLite runs with `journal_mode = WAL` and `synchronous = FULL`, so a committed booking survives a power cut of the server.
2. **Idempotency:** the tablet creates a random `bookingId` (UUID) per booking. The server stores only `(bookingId, day)` in `arrival_receipts` in the same transaction. A retry with the same ID returns the original result and does not count twice. No time of day, no mode, no employee. Receipts are deleted after the day ends.
3. Undo (`DELETE /api/arrivals/:bookingId` with the undo token) is a compensating update in one transaction. The undo token stays in memory with no name. After a server restart a booking can no longer be undone, but it is never lost.

**Tablet side**
1. The tablet shows "gespeichert" only after the server confirms.
2. If the server cannot be reached (server rebooting, Wi-Fi down), the booking goes into a small **outbox** in `localStorage` (`bookingId`, `employeeId`, `modeId`, `day`). It is resent automatically with backoff and on reconnect. The UI shows "wird übertragen …" and a counter of pending bookings.
3. Undo of a booking that is still in the outbox simply removes it there.
4. **Privacy limit:** the outbox briefly holds one booking per person on the device. Entries are removed as soon as the server confirms them. Entries for a past day are sent with their original `day` (the server accepts only today or yesterday, otherwise it rejects them). No other history is kept on the tablet. This goes into the README privacy section.

---

## 8. UI: Bootstrap 6 (alpha) + uPlot

Base layout: Bootstrap 6 (alpha). Admin pages have a navbar. Reception and kiosk pages are full-screen.

| Page | Bootstrap | uPlot |
|---|---|---|
| Kiosk | Large `btn` grid, paged names, mode buttons with emoji icons, `alert` notice, undo countdown, outbox status badge | – |
| Commute dashboard | `card` grid: today/year KPIs, `progress` actual vs. "everyone by car", mode shares, records `list-group` | **Monthly Ø g CO₂/km** line + **previous-year average** as a dashed series |
| Meals dashboard | KPI cards, `progress` veg vs. mixed, footnote planned vs. estimated months | Optional monthly saved kg as bars (`uPlot.paths.bars`) |
| PV dashboard | "Now" KPI cards, stale-data `alert` | **Today's curve**: PV kW + load kW, gaps as `null`. **Yield per month** as bars |
| Admin | Tabs per section (Notice, Employees, Modes, Meal plan, Settings, PV, Users), tables with inline forms, switches | – |
| Meal plan preview/correct | `table-sm` with sticky header, warnings `alert-warning`, errors per sheet | – |

Comparison bars stay as Bootstrap `progress`, because uPlot is meant for time and bar series. Charts use `ResizeObserver`, and legend and tooltips are off on the reception screen. Axis labels and units come from the embedded i18n keys, and axis values are formatted with `Intl`.

All JS moves out of the templates into `public/js/*.js`, so `@fastify/helmet` can enforce a strict CSP (`script-src 'self'`).

---

## 9. Project layout

```
server/
  locales/de/*.json
  src/
    main.ts                 Fastify adapter, view engine, static, session, csrf, multipart, global pipe/interceptor
    app.module.ts
    config/                 env schema (zod): ANREISE_DB, ANREISE_PORT, ANREISE_HOST, ANREISE_TIMEZONE, ANREISE_ADMIN_*
    common/                 ClockService, schemas.ts, flash, error filter
    i18n/                   I18nModule, I18nService, LocaleResolver, nunjucks globals
    database/               Drizzle schema, migrations, seed
    auth/                   users, roles, permissions, guard, decorators, session store, login, user admin
    settings/               SettingsService (typed, zod-validated values)
    commute/                ArrivalService, UndoStore, ReceiptService, kiosk controller, arrivals API
    meals/                  MealPlanParser + sheet vocabulary, NutritionService, import/correct controllers
    pv/                     FroniusSource, DemoSource, PvRecorder, PvCollector, PvService
    comparisons/            comparison data + compare()
    dashboards/             public pages + /api/dashboard/*, rotation, redirects
    admin/                  admin pages, CSV export
  views/                    Nunjucks templates
  public/                   app.css, js/*.js, manifest.json
  test/
```

### Routes (English paths, old German URLs redirect)

| New path | Old path (301) | Permission |
|---|---|---|
| `/` | – | public → `/dashboard/commute` (keeps `?reception`; old `?empfang` also works) |
| `/dashboard/commute`, `/dashboard/meals`, `/dashboard/pv` | `/dashboard/anreise`, `/dashboard/verpflegung`, `/ernaehrung` | public |
| `/api/dashboard/{commute,meals,pv}` | `/api/dashboard/{anreise,verpflegung}` | public |
| `/login`, `/logout` | `/erfassung/login`, `/verwaltung/login` | – |
| `/kiosk` | `/erfassung` | `arrival:book` |
| `POST /api/arrivals`, `DELETE /api/arrivals/:bookingId` | `/api/anreise`, `/api/anreise/storno` | `arrival:book` |
| `/admin` | `/verwaltung` | any admin permission |
| `/admin/employees[/:id]` | `/verwaltung/mitarbeitende…` | `employees:manage` |
| `/admin/modes/:id` | `/verwaltung/verkehrsmittel/…` | `modes:manage` |
| `/admin/settings` | `/verwaltung/einstellungen` | `settings:manage` |
| `/admin/notice` | `/verwaltung/hinweis` | `notice:manage` |
| `/admin/pv` | `/verwaltung/pv` | `pv:manage` |
| `/admin/meal-plans`, `…/confirm`, `…/:month`, `…/:month/delete` | `/verwaltung/essensplan…` | `mealPlan:manage` |
| `/admin/export.csv` | `/verwaltung/export.csv` | `export:read` |
| `/admin/users…` | – | `users:manage` |
| `/signup/:token` | `/eintragen/<token>` | public, token-gated (not in this plan's original scope - added on request) |

The JSON responses move to camelCase. Since the dashboard JS is rewritten too, there is no compatibility need.

---

## 10. Data layer and migration

- Table and column names are already English (`employees`, `modes`, `daily_totals`, `meals`, `meal_imports`, `settings`, `pv_*`). Drizzle maps them to camelCase properties.
- Port `db.py`'s `SCHEMA` exactly as `0000_baseline.sql` (`CREATE TABLE IF NOT EXISTS` plus the legacy `ALTER TABLE` steps). Against a live Flask DB this is a no-op. Then `0001_auth_and_receipts.sql`.
- Settings keys are kept as stored (`privacy_min_trips_today`, …). `SettingsService` maps them to a typed, zod-validated object.
- Keep column types (TEXT dates, INTEGER flags), so rolling back to Flask stays possible until cutover is done.
- Keep the upsert as one `INSERT … ON CONFLICT DO UPDATE`.
- Port `overview`, `records`, `monthly`, `nutrition` and the PV overview as pure functions with unit tests.
- `PRAGMA foreign_keys = ON`, `journal_mode = WAL`, `synchronous = FULL`. Keep the daily `.backup` cron.

---

## 11. Tests: the Python suite is the specification

Port all 59 tests (`tests/test_app.py`, `test_essensplan.py`, `test_pv.py`) with the same scenarios and dates. Add:

- **Roles:** every role × every protected route (allowed → 2xx/3xx, denied → 403, anonymous → login redirect or 401). Dashboards stay reachable without login.
- **Auth:** a device session survives an app restart, admin sessions expire after 12 h, revoked sessions and deactivated users are locked out.
- **CSRF:** a missing or wrong token gives 403 on every POST/DELETE.
- **Durability:** a booking is visible right after a simulated crash (new app instance on the same DB file). The same `bookingId` sent twice counts once. Undo after a restart gives 410 and the booking stays. Bookings for days older than yesterday are rejected.
- **Privacy:** `arrival_receipts` holds no mode or employee. Bookings leave no user/session columns. Captured logs during a booking contain no employee or mode ID. Response schemas reject extra fields.
- **i18n:** every used key exists in `de`, and templates contain no untranslated text.
- **Temporal:** "today" around midnight and DST changes in `Europe/Berlin`.
- **Migration:** a DB created by the Flask app opens, migrates, and the dashboard values match (parity script against both servers with a fixed date; it maps snake_case to camelCase).

Meal plan fixtures are generated with `exceljs` and mirror the openpyxl fixtures (new template, legacy template, hidden sheet, wrong weekdays, multi-month). Also add real housekeeping files.

---

## 12. Phases

| # | Phase | Done when |
|---|---|---|
| 0 | **Scaffold:** `server/`, Nest 12 + Fastify, ESM, TypeScript 6 on Node 26, Nunjucks, static + vendored Bootstrap/uPlot, global zod pipe + serializer, I18nModule with `de`, ClockService (Temporal), Vitest, lint (no `Date`, no untranslated text) | Translated sample page with a validated view model renders |
| 1 | **Data layer:** Drizzle schema, baseline + new migrations, seed (from locale), SettingsService | A copied production DB opens unchanged |
| 2 | **Auth & roles:** users/roles/sessions, session store, login/logout, guard + decorators, CSRF, rate limit, first admin, CLI | Role × route matrix is green |
| 3 | **Commute core:** ArrivalService, receipts, undo, kiosk page + outbox JS, arrivals API, commute dashboard API with privacy threshold, records, monthly, comparisons | Ported commute tests + durability tests are green |
| 4 | **Dashboards UI:** three public pages, Bootstrap cards, uPlot charts, rotation, redirects | Checked on a 1080p screen and a tablet |
| 5 | **Admin:** employees, modes, settings, notice, PV settings, CSV export, users, plus the self-signup link (`/signup/:token`, `anreise/app.py`'s `/eintragen/<token>`, not in this plan's original scope - added on request) | Ported admin tests are green |
| 6 | **Meal plan:** parser port, preview/confirm/correct/delete, NutritionService, housekeeping access | Ported `test_essensplan.py` and nutrition tests are green |
| 7 | **PV:** sources, recorder, collector, dashboard API, admin status | Ported `test_pv.py` is green. Demo runs 24 h on the target server |
| 8 | **Deploy:** build, systemd unit (`node dist/main.js`, `TZ=Europe/Berlin`), `install.sh` for any systemd-based Linux server with Node 26 and build tools (a Raspberry Pi is optional), README + CLAUDE.md. *Changed on request: deployed as app `co2tracking` through the Rennfrastructure Ansible repo and GitLab CI (`.gitlab-ci.yml`), instead of an own `install.sh`.* | Fresh install and update from Flask both work |
| 9 | **Cutover:** stop Flask → back up DB → start Nest on the same DB and port → log in each tablet once with its device account → remove Python code after one release | Tablets book, dashboards show unchanged values |

Phases 3–7 depend on 0–2 but can otherwise run in parallel.

---

## 13. Risks

- **Excel parsing** (openpyxl vs. exceljs): merged cells, formula results, date cells, hidden sheets. Use real files as fixtures.
- **Number formatting and rounding** differ between Python and JS. Compare with a tolerance in parity tests and write settings in the same string format.
- **Tablet logins at cutover:** old cookies stop working. Each tablet needs one login on site.
- **Target server:** any systemd-based Linux host on the same LAN as the tablets, with Node 26 and build tools. A Raspberry Pi is optional. `pnpm install --frozen-lockfile` compiles the native modules (`better-sqlite3`, `@node-rs/argon2`) there if no prebuild fits. They must be listed under `allowBuilds` in `pnpm-workspace.yaml`, otherwise pnpm skips their build scripts. The server needs a fixed IP and correct time (NTP), because the server date decides the booking day.
- **Later upgrade to TypeScript 7:** keep it as a separate step after cutover. It mainly affects the build tooling (Nest CLI / SWC / Vitest), not the code.
- **Tablet outbox:** it is the one place where a single booking is briefly linked to a person outside the server. It must stay small, short-lived and documented.
- **Bootstrap 6 is a pre-release (`6.0.0-alpha.1`):** class names and markup may still change before a stable release. Pin the exact version (no `^`), re-check the diff on every bump, and revisit this choice before cutover (phase 9) if 6 has not reached a stable release by then.
