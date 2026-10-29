import { Module } from "@nestjs/common";

import { SettingsModule } from "../settings/settings.module.js";
import { MealPlanService } from "./meal-plan.service.js";
import { MealPlansController } from "./meal-plans.controller.js";
import { MealsDashboardController } from "./meals-dashboard.controller.js";
import { NutritionService } from "./nutrition.service.js";

@Module({
  imports: [SettingsModule],
  controllers: [MealPlansController, MealsDashboardController],
  providers: [MealPlanService, NutritionService],
  exports: [MealPlanService],
})
export class MealsModule {}
