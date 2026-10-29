import { Module } from "@nestjs/common";

import { SettingsModule } from "../settings/settings.module.js";
import { ArrivalService } from "./arrival.service.js";
import { ArrivalsController } from "./arrivals.controller.js";
import { CommuteDashboardController } from "./dashboard.controller.js";
import { CommuteDashboardService } from "./dashboard.service.js";
import { KioskController } from "./kiosk.controller.js";
import { ReceiptService } from "./receipt.service.js";
import { UndoStore } from "./undo-store.js";

@Module({
  imports: [SettingsModule],
  controllers: [KioskController, ArrivalsController, CommuteDashboardController],
  providers: [ArrivalService, ReceiptService, UndoStore, CommuteDashboardService],
})
export class CommuteModule {}
