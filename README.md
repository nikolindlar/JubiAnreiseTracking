# Anreise-CO₂-Tracking – NestJS server

Reimplementation of the former Flask app (removed; see git history). Plan and phases:
[docs/reimplementation-nestjs.md](../docs/reimplementation-nestjs.md). Status: phase 7 (PV).

Requires Node 26 (Temporal is built in) and pnpm. Packages that may run install scripts are listed under
`allowBuilds` in `pnpm-workspace.yaml`.

```bash
pnpm install
pnpm dev             # nest start --watch → http://localhost:8080
pnpm start           # nest start (build + run once)
pnpm build           # nest build → dist/
pnpm start:prod      # node dist/main.js (production, after pnpm build)
pnpm test            # Vitest
pnpm vitest run test/validation.spec.ts -t "route params"   # single file / test
pnpm lint && pnpm typecheck
pnpm format
pnpm user:create -- <username> <password> <role>[,<role>...]   # admin | housekeeping | kiosk
```

Build, run and watch go through the Nest CLI (`nest-cli.json`, tsc builder with `tsconfig.build.json`).
In `pnpm dev`, changes in `src/` recompile and restart, and templates in `views/` are re-read on every request
(no cache outside production). Changes in `locales/` are loaded at startup, so they need a restart.

Configuration via environment or a local `.env` (see `.env.example`): `ANREISE_HOST`, `ANREISE_PORT`,
`ANREISE_TIMEZONE`, `ANREISE_DB`, `NODE_ENV`, `ANREISE_SESSION_SECRET` (otherwise a `secret_key` file is
created next to the database, same as the Flask app), `ANREISE_PV_COLLECTOR` (default on), `ANREISE_PV_INTERVAL_SECONDS`, `ANREISE_TRUST_PROXY` (proxy IPs whose `X-Forwarded-*` headers count, e.g. `127.0.0.1,::1` behind Caddy; empty = none), `ANREISE_ADMIN_USERNAME` (default `admin`) and
`ANREISE_ADMIN_PASSWORD`, which together create the first admin user on an empty database. Once at least
one user exists, further accounts (including one per tablet, role `kiosk`) are created with
`pnpm user:create` or the admin Users page (`/admin`, `users:manage`).

## Deployment

Production runs as the systemd service `co2tracking` on the shared app server, configured in the
Rennfrastructure repo (Ansible, `inventory/host_vars/newserver/apps.yml` and its README). `.gitlab-ci.yml`
in the repository root tests every push. For each tag `vX.Y.Z` it builds the release on the server and runs
`app-deploy`, which backs up the SQLite file, switches, health-checks `GET /api/health` and rolls back
(code and database) if the new release is unhealthy.

## Conventions

- **English in code, German in the UI.** All user-visible text comes from `locales/<locale>/*.json`
  (file name = first key segment, e.g. `home.json` → `home.title`). Templates use `t()`, `fmtNumber()`,
  `fmtDate()`. Client scripts get their keys through `clientMessages([...])` and `public/js/i18n.js`.
  Tests fail on missing keys and on literal text in templates.
- **Validation with Zod.** Request data: `@Body({ schema })`, `@Query({ schema })`, `@Param('id', { schema })`.
  Responses and view models: `@ResponseSchema(schema)` on every route (a test enforces it). Use
  `z.strictObject`, so leaked fields fail instead of reaching the client. JSON responses use codecs
  (`plainDate`, `yearMonth`) and are encoded; view models keep Temporal values for the templates.
- **Temporal, never `Date`.** The current time comes only from `ClockService` (lint rules enforce both).
  Tests use `FixedClock` (`test/helpers/fixed-clock.ts`).
- **Errors** are translated by `HttpExceptionFilter`: JSON for `/api/*`, an error page otherwise. Throw
  `AppError(status, code)` with a key under `errors.<code>`.
- **Assets** are served locally (`/static/`, `/static/vendor/bootstrap/`, `/static/vendor/uplot/`); the CSP
  allows no inline scripts or styles, so page scripts live in `public/js/` and data is passed as
  `<script type="application/json">` via `json()`.
- **No access logs** (privacy): Fastify's request logger stays off.
- **Auth.** Every route needs either `@Public()` or `@RequirePermissions(...Permission)`
  (`src/auth/role.ts`); a route with neither is denied, so a forgotten decorator fails closed.
  `@RequirePermissions()` with no arguments means "any logged-in role" (e.g. `/logout`). Roles
  (`admin`, `housekeeping`, `kiosk`) map to permissions; controllers check permissions, never roles.
  Sessions are server-side (`sessions` table, see `src/auth/session-store.ts`), so they survive a
  restart and can be revoked. POST/DELETE routes that aren't `@Public()` also need ``.
- **Commute booking durability** (`src/commute/`). `POST /api/arrivals` commits the booking and an
  idempotency receipt (`arrival_receipts`: just a client-chosen `bookingId` and the day, never the
  employee or mode) in one transaction before answering, so a retry with the same `bookingId` is
  recognised rather than counted twice. Only today or yesterday are bookable. Undo tokens
  (`UndoStore`) live only in memory and carry no name; after a restart a booking can no longer be
  undone, but it is never lost. The kiosk page's outbox (`public/js/kiosk.js`) saves a booking to
  `localStorage` before attempting to send it, for the same reason. An entry the server refuses for good
  (400, 404, 409, 422) is dropped instead of retried, so it cannot hold back the entries queued behind it.
  The kiosk page reloads itself every 15 minutes for fresh names and notice, but only from the start screen.
- **Dashboards and rotation** (`src/dashboards/`). `/`, `/dashboard/anreise`, `/dashboard/verpflegung` and
  `/ernaehrung` 301-redirect to the new English paths; `rotation.ts` decides the reception screen's next
  page and countdown, active only with `?reception` (or the legacy `?empfang`) in the URL. The commute
  dashboard (`views/pages/dashboard-commute.njk`, `public/js/dashboard-commute.js`) polls
  `GET /api/dashboard/commute` and renders Bootstrap cards, the saving bar (`public/js/saving-bar.js`: emitted
  plus saved is the comparison value, shared with the meals dashboard) and a uPlot trend chart; the meals
  dashboard (`dashboard-meals.js`) polls `GET /api/dashboard/meals`, the PV dashboard (`dashboard-pv.js`)
  `GET /api/dashboard/pv` (uPlot curve of today and monthly bars). With `?reception` the page gets
  `class="reception"` on `<html>`, and `app.css` turns it into a screen nobody can scroll: the type scales
  with the screen, blocks marked `detail` are left out and blocks marked `fill` share the height that is left,
  so each dashboard fits one screen exactly. Charts take their size from the CSS (`.chart`) and their colors
  through `themeColor()` in `chart-theme.js`, which resolves Bootstrap's `light-dark()` variables for the canvas.
- **Bootstrap 6 alpha's utility names differ from 5**: breakpoints are a prefix (`lg:col-6`, not
  `col-lg-6`), theme colors are applied with a separate `.theme-<name>` class (`btn-outline theme-primary`,
  `alert theme-danger`, `badge theme-warning`) rather than a suffixed class, checkboxes are `.check` (not
  `.form-check`/`.form-check-input`, which no longer exist), and there is no
  `.text-*`/`.bg-*`/`.display-*`/`.card-title` from Bootstrap 5 — use `.fg-*`/`.bg-*` (the new layer/theme
  scale) and the `.fs-*` step scale instead. Before using a class, grep `node_modules/bootstrap/dist/css/bootstrap.css`
  for it; nothing else catches a class that silently doesn't exist. The spacing steps are smaller than in
  Bootstrap 5 as well: `-3` is 0.5rem, `-5` 1rem, `-7` 1.5rem, up to `-12` (3rem). The `primary` theme is
  remapped to a neutral in `app.css`; green stays for what was saved, yellow for the PV system.
- **Admin forms** (`src/admin/`, `views/pages/admin.njk`). One page, sections hidden per-permission (see
  `AdminController`); each row is its own `<form>` targeted by other inputs via the HTML `form="id"`
  attribute, same trick `anreise/app.py`'s templates used, so a table of editable rows needs only one
  `<form>` per row. Dangerous actions (delete, revoke, renew) use a translated `data-confirm="…"` attribute
  instead of an inline `onclick`, which strict CSP blocks; `public/js/admin.js` adds the `confirm()` gate.
  A group of same-named checkboxes (`closedMonths`, `roles`) decodes to a string, a string array, or
  nothing depending on how many are checked - `checkboxGroup()` in `common/validation/schemas.ts`
  normalizes that. Deactivating a user (or an admin revoking one specific session) takes effect on the
  very next request: `PermissionsGuard` re-checks the live `users.active` flag every time, it does not
  trust the session's cached roles alone. Removing the `admin` role or the last active admin's active flag
  is refused (`UsersService.countActiveAdmins`), so the admin UI can never lock everyone out.
- **Self-signup** (`src/signup/`, not in the original plan - added on request). `GET/POST /signup/:token`
  is public and only ever inserts a new `employees` row (`EmployeesService.addSelf`); the token is compared
  with `timingSafeEqual` and can be renewed from the admin Employees section if it leaks. A raw (non-JSON,
  non-view) response, like the CSV export, needs `@RawResponse()` instead of `@ResponseSchema` to pass the
  "every route documents its response" check.
- **Meal plan** (`src/meals/`). `meal-plan-parser.ts` ports `anreise/essensplan.py` on top of exceljs: rows are
  found by their German labels (`sheet-vocabulary.de.ts`, an input format, not UI text), merged-over cells read
  as empty and formulas as their cached result, matching openpyxl's read-only mode. The parser returns message
  _codes_ with parameters; `meal-plan-messages.ts` translates them. Upload (`POST /admin/meal-plans`, multipart,
  5 MB) only renders a preview, the plans travel back as JSON in a hidden field and are re-validated by Zod on
  `…/confirm`, which replaces whole months. `meal_imports` timestamps keep Flask's local `YYYY-MM-DDTHH:MM`
  format so a rollback still reads them. `nutrition.ts` is the pure port of `db.py`'s `nutrition()`. Multipart
  fields are attached to the body as plain values (`app.factory.ts`), so `@Body({ schema })` and the CSRF check
  work as for urlencoded forms. Housekeeping (`mealPlan:manage`) sees only this section of `/admin`.
- **PV** (`src/pv/`). `PvCollector` polls the source from the `pv_source` setting (inverter host, `demo`, or
  empty = off) every `ANREISE_PV_INTERVAL_SECONDS` (default 60) via `@nestjs/schedule`; it re-reads the setting on
  every poll and never runs under `NODE_ENV=test` or with `ANREISE_PV_COLLECTOR=0` (tests call `poll()`
  directly). `pv-recorder.ts` ports `pv.py`'s `record()`: energy from counter deltas, otherwise from power
  integrated over gaps up to 15 minutes; samples are kept 3 days. Days and today's curve use the local day
  in `ANREISE_TIMEZONE` (a DST day is 23 or 25 hours). The `pv_*` tables are `pv.py`'s schema unchanged
  (`0002_pv.sql`). Note that better-sqlite3 binds JS numbers as REAL, so integer arithmetic on bound parameters
  in SQL needs a `CAST(? AS INTEGER)`.
