import "reflect-metadata";

import type { Type } from "@nestjs/common";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ThrottlerGuard } from "@nestjs/throttler";

import { configureApp, createAdapter } from "../../src/app.factory.js";
import { AppModule } from "../../src/app.module.js";
import { ClockService } from "../../src/common/clock/clock.service.js";
import { DatabaseService } from "../../src/database/database.service.js";
import { SettingsService } from "../../src/settings/settings.service.js";
import { FixedClock } from "./fixed-clock.js";

export interface TestApp {
  app: NestFastifyApplication;
  clock: FixedClock;
  database: DatabaseService;
  inject: NestFastifyApplication["inject"];
  close: () => Promise<void>;
}

/**
 * The real app (same Fastify setup as production) with a fixed clock ("today"
 * is 2026-10-01 like the Python tests) and a fresh in-memory, migrated and
 * seeded database, isolated per test.
 */
export async function createTestApp(
  options: {
    controllers?: Type[];
    clock?: FixedClock;
    database?: DatabaseService;
    trustProxy?: string;
    /** The login rate limit; off by default, since most tests log in several times in a row from 127.0.0.1. */
    rateLimit?: boolean;
  } = {},
): Promise<TestApp> {
  const clock = options.clock ?? FixedClock.at("2026-10-01T10:00");
  const database = options.database ?? new DatabaseService(":memory:");
  let builder = Test.createTestingModule({
    imports: [AppModule],
    controllers: options.controllers ?? [],
  })
    .overrideProvider(ClockService)
    .useValue(clock)
    .overrideProvider(DatabaseService)
    .useValue(database);
  if (!options.rateLimit) {
    builder = builder.overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true });
  }
  const moduleRef = await builder.compile();
  // No Nest logs in tests: expected errors (e.g. a rejected response) would only add noise
  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    createAdapter(options.trustProxy),
    {
      logger: false,
    },
  );
  await configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  // Matches the Python fixture's convention (see CLAUDE.md): tests that cover the
  // threshold itself set it explicitly via SettingsService.
  app.get(SettingsService).set({ privacyMinTripsToday: 0 });
  return { app, clock, database, inject: app.inject.bind(app), close: () => app.close() };
}
