import { Module } from "@nestjs/common";

import { EmployeesModule } from "../employees/employees.module.js";
import { SettingsModule } from "../settings/settings.module.js";
import { LegacySignupController, SignupController } from "./signup.controller.js";

@Module({
  imports: [SettingsModule, EmployeesModule],
  controllers: [SignupController, LegacySignupController],
})
export class SignupModule {}
