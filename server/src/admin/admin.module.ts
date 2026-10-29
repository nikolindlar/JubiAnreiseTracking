import { Module } from '@nestjs/common';

import { EmployeesModule } from '../employees/employees.module.js';
import { MealsModule } from '../meals/meals.module.js';
import { PvModule } from '../pv/pv.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { AdminController } from './admin.controller.js';
import { AdminSettingsController } from './admin-settings.controller.js';
import { EmployeesController } from './employees.controller.js';
import { ExportController } from './export.controller.js';
import { ModesController } from './modes.controller.js';
import { ModesService } from './modes.service.js';
import { NoticeController } from './notice.controller.js';
import { PvSettingsController } from './pv-settings.controller.js';
import { UsersController } from './users.controller.js';

@Module({
  imports: [SettingsModule, EmployeesModule, MealsModule, PvModule],
  controllers: [
    AdminController,
    EmployeesController,
    ModesController,
    AdminSettingsController,
    NoticeController,
    PvSettingsController,
    ExportController,
    UsersController,
  ],
  providers: [ModesService],
})
export class AdminModule {}
