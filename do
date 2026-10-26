warning: in the working copy of 'CLAUDE.md', LF will be replaced by CRLF the next time Git touches it
[1mdiff --git a/CLAUDE.md b/CLAUDE.md[m
[1mindex 6bfe016..5d16375 100644[m
[1m--- a/CLAUDE.md[m
[1m+++ b/CLAUDE.md[m
[36m@@ -4,7 +4,17 @@[m [mThis file provides guidance to Claude Code (claude.ai/code) when working with co[m
 [m
 ## Overview[m
 [m
[31m-Flask app (served by waitress, deployed on a Raspberry Pi) that tracks employee commute CO₂ via tablets at the entrances, and shows reception dashboards for commute, catering (vegetarian vs. mixed diet, from an imported Excel meal plan), and a Fronius PV system. All UI text, routes, comments, and the README are in **German**; keep new code and text in German to match.[m
[32m+[m[32mFlask app (served by waitress, deployed on a Raspberry Pi) that tracks employee commute CO₂ via tablets at the entrances, and shows reception dashboards for commute, catering (vegetarian vs. mixed diet, from an imported Excel meal plan), and a Fronius PV system. All UI text, routes, comments, and the README are in **German**; keep changes to the Flask app in German to match.[m
[32m+[m
[32m+[m[32m**A NestJS reimplementation is in progress in `server/`** (plan: `docs/reimplementation-nestjs.md`). There the rules are different: code is in English, UI text only through i18n (`server/locales/de`), Zod schemas for every request and response, Temporal instead of `Date`. See `server/README.md` for commands and conventions. Node 26, TypeScript 6 (pinned `~6.0`), **pnpm** (not npm).[m
[32m+[m
[32m+[m[32m```bash[m
[32m+[m[32mcd server[m
[32m+[m[32mpnpm test                                   # Vitest; single test: pnpm vitest run test/app.spec.ts -t "CSP"[m
[32m+[m[32mpnpm lint && pnpm typecheck[m
[32m+[m[32mpnpm dev                                    # nest start --watch → http://localhost:8080[m
[32m+[m[32mpnpm build                                  # nest build; production: pnpm start:prod[m
[32m+[m[32m```[m
 [m
 ## Commands[m
 [m
