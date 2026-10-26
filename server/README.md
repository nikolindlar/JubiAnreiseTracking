# Anreise-CO₂-Tracking – NestJS server

Reimplementation of the Flask app in the repository root. Plan and phases:
[docs/reimplementation-nestjs.md](../docs/reimplementation-nestjs.md). Status: phase 0 (scaffold).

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
```

Build, run and watch go through the Nest CLI (`nest-cli.json`, tsc builder with `tsconfig.build.json`).
In `pnpm dev`, changes in `src/` recompile and restart, and templates in `views/` are re-read on every request
(no cache outside production). Changes in `locales/` are loaded at startup, so they need a restart.

Configuration via environment or a local `.env` (see `.env.example`): `ANREISE_HOST`, `ANREISE_PORT`,
`ANREISE_TIMEZONE`, `NODE_ENV`.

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
