import { Inject, Injectable, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import { SchedulerRegistry } from "@nestjs/schedule";

import { ClockService } from "../common/clock/clock.service.js";
import { APP_CONFIG, type AppConfig } from "../config/app-config.js";
import { DatabaseService } from "../database/database.service.js";
import { SettingsService } from "../settings/settings.service.js";
import { recordReading } from "./pv-recorder.js";
import { makeSource, type PvSource } from "./sources.js";

export const PV_SOURCE_FACTORY = Symbol("PV_SOURCE_FACTORY");
export type PvSourceFactory = (setting: string) => PvSource | undefined;

const INTERVAL_NAME = "pv-collector";

/**
 * Polls the PV source every ANREISE_PV_INTERVAL_SECONDS (anreise/pv.py's
 * Collector thread). Started only if ANREISE_PV_COLLECTOR is on, never in
 * tests; tests call poll() directly. The setting is re-read on every poll, so
 * changing the source in the admin UI takes effect without a restart. Errors
 * (network, inverter off at night, …) are kept for the admin status only.
 */
@Injectable()
export class PvCollector implements OnApplicationBootstrap {
  private readonly logger = new Logger(PvCollector.name);
  private polling = false;
  /** The interval is registered (the collector runs in this process). */
  running = false;
  lastError: string | null = null;
  lastOk: Temporal.Instant | null = null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(PV_SOURCE_FACTORY) private readonly sourceFor: PvSourceFactory,
    private readonly database: DatabaseService,
    private readonly settings: SettingsService,
    private readonly clock: ClockService,
    private readonly scheduler: SchedulerRegistry,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.pvCollector) {
      return;
    }
    this.scheduler.addInterval(
      INTERVAL_NAME,
      setInterval(() => void this.poll(), this.config.pvIntervalSeconds * 1000),
    );
    this.running = true;
    void this.poll();
  }

  /** One poll; does nothing while the previous one is still waiting for the inverter. */
  async poll(): Promise<void> {
    if (this.polling) {
      return;
    }
    this.polling = true;
    try {
      const source = this.sourceFor(this.settings.get().pvSource);
      if (!source) {
        return;
      }
      const reading = await source.read(this.clock.now());
      recordReading(this.database.sqlite, reading, this.clock.instant(), this.clock.timeZone);
      this.lastOk = this.clock.instant();
      this.lastError = null;
    } catch (error) {
      const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      if (message !== this.lastError) {
        this.logger.warn(`PV poll failed: ${message}`);
      }
      this.lastError = message;
    } finally {
      this.polling = false;
    }
  }
}

export const pvSourceFactoryProvider = {
  provide: PV_SOURCE_FACTORY,
  useValue: makeSource satisfies PvSourceFactory,
};
