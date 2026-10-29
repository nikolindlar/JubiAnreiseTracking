import { Module } from '@nestjs/common';

import { SettingsModule } from '../settings/settings.module.js';
import { PvCollector, pvSourceFactoryProvider } from './pv-collector.js';
import { PvDashboardController } from './pv-dashboard.controller.js';
import { PvService } from './pv.service.js';

/** Needs ScheduleModule.forRoot() in AppModule for the collector's interval. */
@Module({
  imports: [SettingsModule],
  controllers: [PvDashboardController],
  providers: [PvCollector, PvService, pvSourceFactoryProvider],
  exports: [PvService, PvCollector],
})
export class PvModule {}
