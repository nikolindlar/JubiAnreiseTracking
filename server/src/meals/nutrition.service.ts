import { Injectable } from '@nestjs/common';

import { ClockService } from '../common/clock/clock.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { MealPlanService } from './meal-plan.service.js';
import { type Nutrition, nutrition } from './nutrition.js';

/** Feeds nutrition() with today's settings, clock and imported plans. */
@Injectable()
export class NutritionService {
  constructor(
    private readonly settings: SettingsService,
    private readonly mealPlans: MealPlanService,
    private readonly clock: ClockService,
  ) {}

  get(): Nutrition & { readonly date: Temporal.PlainDate } {
    const today = this.clock.today();
    return {
      date: today,
      ...nutrition({
        settings: this.settings.get(),
        today,
        plannedMonths: this.mealPlans.plannedMonths(today.year),
        plannedDays: this.mealPlans.plannedDays(today.year),
      }),
    };
  }
}
