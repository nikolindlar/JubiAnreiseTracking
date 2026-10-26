# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Flask app (served by waitress, deployed on a Raspberry Pi) that tracks employee commute CO₂ via tablets at the entrances, and shows reception dashboards for commute, catering (vegetarian vs. mixed diet, from an imported Excel meal plan), and a Fronius PV system. All UI text, routes, comments, and the README are in **German**; keep changes to the Flask app in German to match.

**A NestJS reimplementation is in progress in `server/`** (plan: `docs/reimplementation-nestjs.md`). There the rules are different: code is in English, UI text only through i18n (`server/locales/de`), Zod schemas for every request and response, Temporal instead of `Date`. See `server/README.md` for commands and conventions. Node 26, TypeScript 6 (pinned `~6.0`), **pnpm** (not npm).

```bash
cd server
pnpm test                                   # Vitest; single test: pnpm vitest run test/app.spec.ts -t "CSP"
pnpm lint && pnpm typecheck
pnpm dev                                    # nest start --watch → http://localhost:8080
pnpm build                                  # nest build; production: pnpm start:prod
```

## Commands

Dependencies are managed with uv (`pyproject.toml`, `uv.lock`, Python 3.14). `requirements.txt` is still used by `deploy/install.sh` on the Pi, so keep both in sync when adding dependencies. pytest is not a declared dependency.

```bash
uv sync
uv run --with pytest python -m pytest                                  # all tests
uv run --with pytest python -m pytest tests/test_app.py::test_undo_expires   # single test
uv run python run.py                                                   # http://localhost:8080
```

Use `python -m pytest`, not bare `pytest`. The project isn't an installable package, so bare `pytest` fails with `No module named 'anreise'`.

`run.py` reads a local `.env` (copy from `.env.example`). Login fails unless `ANREISE_KIOSK_PASSWORD` and `ANREISE_ADMIN_PASSWORD` are set. Other env vars: `ANREISE_DB` (default `anreise.sqlite3`), `ANREISE_PORT`, `ANREISE_HOST`, `ANREISE_SECRET_KEY` (otherwise a `secret_key` file is created next to the DB). To reset local data, delete `anreise.sqlite3`.

## Architecture

- `anreise/app.py` contains `create_app(config)`, which initializes the DB schema, starts the PV background thread, and registers all routes inside `register_routes(app)` as closures. Pages are server-rendered Jinja templates. The dashboards poll JSON endpoints (`/api/dashboard/{anreise,verpflegung,pv}`) and render client-side with inline JS. `_rotation.html` handles automatic switching between dashboards when `?empfang` is in the URL.
- `anreise/db.py` is all SQLite access (raw `sqlite3`, no ORM): schema, seed defaults, settings key/value store, overview/records/monthly aggregates, and nutrition calculations. **Migrations happen in `init_db`** with idempotent `ALTER TABLE ... ADD COLUMN` checks via `PRAGMA table_info`. Add new columns the same way, because production DBs already exist.
- `anreise/pv.py` has its own schema (`pv_*` tables), `FroniusSource`/`DemoSource` (setting `demo`), and a `Collector` thread that polls every minute. Daily sums are computed locally from counter deltas, or by integrating power when no meter counters are available.
- `anreise/essensplan.py` parses and validates the monthly housekeeping Excel plan (openpyxl). It finds rows by their German labels in column A, not by fixed cells, and supports an older template without a "Lunch" row. Upload → preview → confirm (replaces whole months) → optional manual correction.
- `anreise/vergleiche.py` holds the static comparison lists (distances, flights) shown on the commute dashboard.

### Invariants to preserve

- **Privacy by design:** no individual bookings are ever stored. A booking (`record_arrival`) only increments the `daily_totals` row for (day, mode); the employee ID is used just to look up the distance. Undo tokens live only in memory (`app.extensions["anreise_undo"]`) and contain no name. Today's data is hidden everywhere (totals, shares, records, API) until `privacy_min_trips_today` arrivals exist. Tests enforce this.
- CO₂ and baseline values are fixed at booking time. Changing a factor later must not rewrite history.
- Auth: there are two passwords. The kiosk session lasts 400 days. The admin session (`admin_until`) expires after 12 h, and admin also grants kiosk access but not the other way round. Admin POSTs require a `csrf` form field that matches the session.

## Tests

`tests/test_app.py` builds the app with `TESTING=True` (this disables the PV collector thread), a temp DB, and an injectable `TODAY` callable (`app.state["today"]`) for date control. Its fixture sets the privacy threshold to 0. Tests that cover the threshold set it explicitly through `set_privacy`.
