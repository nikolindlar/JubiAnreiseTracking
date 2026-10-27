# Anreise-CO₂-Tracking – NestJS server

Reimplementation of the Flask app in the repository root. Plan and phases:
[docs/reimplementation-nestjs.md](../docs/reimplementation-nestjs.md). Status: phase 4 (dashboards UI).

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
created next to the database, same as the Flask app), `ANREISE_ADMIN_USERNAME` (default `admin`) and
`ANREISE_ADMIN_PASSWORD`, which together create the first admin user on an empty database. Once at least
one user exists, further accounts (including one per tablet, role `kiosk`) are created with
`pnpm user:create` or the admin Users page (phase 5).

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
  restart and can be revoked. POST/DELETE routes that aren't `@Public()` also need `@UseGuards(CsrfGuard)`.
- **Commute booking durability** (`src/commute/`). `POST /api/arrivals` commits the booking and an
  idempotency receipt (`arrival_receipts`: just a client-chosen `bookingId` and the day, never the
  employee or mode) in one transaction before answering, so a retry with the same `bookingId` is
  recognised rather than counted twice. Only today or yesterday are bookable. Undo tokens
  (`UndoStore`) live only in memory and carry no name; after a restart a booking can no longer be
  undone, but it is never lost. The kiosk page's outbox (`public/js/kiosk.js`) saves a booking to
  `localStorage` before attempting to send it, for the same reason.
- **Dashboards and rotation** (`src/dashboards/`). `/`, `/dashboard/anreise`, `/dashboard/verpflegung` and
  `/ernaehrung` 301-redirect to the new English paths; `rotation.ts` decides the reception screen's next
  page and countdown, active only with `?reception` (or the legacy `?empfang`) in the URL. The commute
  dashboard (`views/pages/dashboard-commute.njk`, `public/js/dashboard-commute.js`) polls
  `GET /api/dashboard/commute` and renders Bootstrap cards/progress bars plus a uPlot trend chart; meals
  and PV only have placeholder pages until their data layers land in phases 6 and 7.
- **Bootstrap 6 alpha's utility names differ from 5**: breakpoints are a prefix (`lg:col-6`, not
  `col-lg-6`), theme colors are applied with a separate `.theme-<name>` class (`btn-outline theme-primary`,
  `alert theme-danger`, `badge theme-warning`) rather than a suffixed class, and there is no
  `.text-*`/`.bg-*`/`.display-*`/`.card-title` from Bootstrap 5 — use `.fg-*`/`.bg-*` (the new layer/theme
  scale) and the `.fs-*` step scale instead. Before using a class, grep `node_modules/bootstrap/dist/css/bootstrap.css`
  for it; nothing else catches a class that silently doesn't exist.
