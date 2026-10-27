import { Module } from '@nestjs/common';

import { SettingsModule } from '../settings/settings.module.js';
import { DashboardsController } from './dashboards.controller.js';

@Module({
  imports: [SettingsModule],
  controllers: [DashboardsController],
})
export class DashboardsModule {}
