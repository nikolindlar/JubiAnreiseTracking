import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { hours, minutes, seconds, ThrottlerModule } from "@nestjs/throttler";

import { AdminModule } from "./admin/admin.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { CommonModule } from "./common/common.module.js";
import { validationProviders } from "./common/validation/validation.providers.js";
import { CommuteModule } from "./commute/commute.module.js";
import { ConfigModule } from "./config/config.module.js";
import { DashboardsModule } from "./dashboards/dashboards.module.js";
import { DatabaseModule } from "./database/database.module.js";
import { I18nModule } from "./i18n/i18n.module.js";
import { MealsModule } from "./meals/meals.module.js";
import { PvModule } from "./pv/pv.module.js";
import { SettingsModule } from "./settings/settings.module.js";
import { SignupModule } from "./signup/signup.module.js";

@Module({
  imports: [
    ConfigModule,
    ScheduleModule.forRoot(),
    CommonModule,
    DatabaseModule,
    SettingsModule,
    I18nModule,
    AuthModule,
    CommuteModule,
    DashboardsModule,
    MealsModule,
    PvModule,
    AdminModule,
    SignupModule,
    ThrottlerModule.forRoot([
      {
        name: "short",
        ttl: seconds(1),
        limit: 3,
      },
      {
        name: "medium",
        ttl: minutes(1),
        limit: 30,
      },
      {
        name: "long",
        ttl: hours(1),
        limit: 300,
      },
    ]),
  ],
  providers: [...validationProviders],
})
export class AppModule {}
