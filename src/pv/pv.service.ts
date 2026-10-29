import { Injectable } from "@nestjs/common";

import { ClockService } from "../common/clock/clock.service.js";
import { DatabaseService } from "../database/database.service.js";
import { SettingsService } from "../settings/settings.service.js";
import { PvCollector } from "./pv-collector.js";
import { type PvOverview, pvOverview, STALE_AFTER_S } from "./pv-overview.js";
import { lastPollTs } from "./pv-recorder.js";

export interface PvStatus {
  /** Last stored poll, if any. */
  readonly last: Temporal.Instant | null;
  /** The last poll is recent enough for live values. */
  readonly fresh: boolean;
  readonly error: string | null;
  /** The collector runs in this process. */
  readonly running: boolean;
}

@Injectable()
export class PvService {
  constructor(
    private readonly database: DatabaseService,
    private readonly settings: SettingsService,
    private readonly clock: ClockService,
    private readonly collector: PvCollector,
  ) {}

  overview(): PvOverview {
    return pvOverview(
      this.database.sqlite,
      this.clock.today(),
      this.settings.get(),
      this.clock.instant(),
      this.clock.timeZone,
    );
  }

  /** Short status for the admin page (anreise/app.py's pv_status). */
  status(): PvStatus {
    const ts = lastPollTs(this.database.sqlite);
    const now = this.clock.instant().epochMilliseconds / 1000;
    return {
      last: ts === null ? null : Temporal.Instant.fromEpochMilliseconds(ts * 1000),
      fresh: ts !== null && now - ts <= STALE_AFTER_S,
      error: this.collector.lastError,
      running: this.collector.running,
    };
  }
}
