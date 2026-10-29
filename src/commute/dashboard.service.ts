import { Injectable } from "@nestjs/common";

import { ClockService } from "../common/clock/clock.service.js";
import { DatabaseService } from "../database/database.service.js";
import { SettingsService } from "../settings/settings.service.js";
import {
  compare,
  DISTANCE_COMPARISONS,
  FLIGHT_COMPARISONS,
  HUMAN_POWER_COMPARISONS,
} from "./comparisons.js";
import { type Overview, overview } from "./overview.js";

export interface CommuteDashboard extends Overview {
  readonly compare: {
    readonly distance: ReturnType<typeof compare>;
    readonly human: ReturnType<typeof compare>;
    readonly flights: ReturnType<typeof compare>;
  };
}

@Injectable()
export class CommuteDashboardService {
  constructor(
    private readonly database: DatabaseService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
  ) {}

  get(): CommuteDashboard {
    const minTripsToday = this.settings.get().privacyMinTripsToday;
    const data = overview(this.database.sqlite, this.clock.today(), minTripsToday);
    return {
      ...data,
      compare: {
        distance: compare(data.yearTotal.km, DISTANCE_COMPARISONS),
        human: compare(data.humanKm, HUMAN_POWER_COMPARISONS),
        flights: compare(data.yearTotal.savedG, FLIGHT_COMPARISONS),
      },
    };
  }
}
