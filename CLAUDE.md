# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

NestJS app (Fastify) in `server/` that tracks employee commute CO₂ via tablets at the entrances, and shows reception dashboards for commute, catering (vegetarian vs. mixed diet, from an imported Excel meal plan), and a Fronius PV system. It replaced an earlier Flask app (removed; still in git history, and many comments name the Python function a piece was ported from). The plan it was built from is `docs/reimplementation-nestjs.md`.

Code is in English, UI text only through i18n (`server/locales/de`), Zod schemas for every request and response, Temporal instead of `Date`. See `server/README.md` for commands, configuration, deployment and conventions. Node 26, TypeScript 6 (pinned `~6.0`), **pnpm** (not npm). The root `README.md` is the German user/operator documentation.

## Commands

```bash
cd server
pnpm test                                   # Vitest; single test: pnpm vitest run test/app.spec.ts -t "CSP"
pnpm lint && pnpm typecheck
pnpm dev                                    # nest start --watch → http://localhost:8080
pnpm build                                  # nest build; production: pnpm start:prod
```

CI (`.gitlab-ci.yml`) runs lint, typecheck, test and build on every push and deploys tags `vX.Y.Z`.

### Invariants to preserve

- **Privacy by design:** no individual bookings are ever stored. A booking only increments the `daily_totals` row for (day, mode); the employee ID is used just to look up the distance. Idempotency receipts hold only a client-chosen booking ID and the day. Undo tokens live only in memory and contain no name. Today's data is hidden everywhere (totals, shares, records, API) until `privacy_min_trips_today` arrivals exist. Tests enforce this.
- CO₂ and baseline values are fixed at booking time. Changing a factor later must not rewrite history.
- Production databases already exist (taken over from the Flask app), so schema changes go into new migrations in `server/src/database/migrations/`, and existing column names stay as they are.
