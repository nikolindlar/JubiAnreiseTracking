import { Inject, Injectable } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';

/**
 * The only place that reads the system clock. Everything else asks the clock,
 * so tests can pin "now" (see test/helpers/fixed-clock.ts).
 */
@Injectable()
export class ClockService {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get timeZone(): string {
    return this.config.timeZone;
  }

  instant(): Temporal.Instant {
    return Temporal.Now.instant();
  }

  now(): Temporal.ZonedDateTime {
    return this.instant().toZonedDateTimeISO(this.timeZone);
  }

  /** Calendar day in the configured time zone; decides which day a booking counts for. */
  today(): Temporal.PlainDate {
    return this.now().toPlainDate();
  }
}
