import { Controller, Get, Redirect } from "@nestjs/common";
import { z } from "zod";

import { Public } from "../auth/public.decorator.js";
import { ResponseSchema } from "../common/validation/response-schema.decorator.js";
import { plainDate } from "../common/validation/schemas.js";
import { compare, FLIGHT_COMPARISONS } from "../commute/comparisons.js";
import { NutritionService } from "./nutrition.service.js";

const mealCounts = z.strictObject({
  breakfast: z.number(),
  lunch: z.number(),
  packs: z.number(),
  coffee: z.number(),
  cake: z.number(),
  dinner: z.number(),
  snack: z.number(),
});

const mealsDashboardResponse = z.strictObject({
  date: plainDate,
  year: z.number(),
  openToday: z.boolean(),
  today: mealCounts.extend({ estimated: z.boolean() }).nullable(),
  plannedMonths: z.array(z.number().int().min(1).max(12)),
  estimatedToDate: z.boolean(),
  openDaysTotal: z.number(),
  openDaysToDate: z.number(),
  daysPerYear: z.number(),
  daysPerOpenDay: z.number(),
  mealsToDate: mealCounts,
  mealCountToDate: z.number(),
  daysToDate: z.number(),
  vegKg: z.number(),
  mixedKg: z.number(),
  savedKg: z.number(),
  yearMealCount: z.number(),
  yearDays: z.number(),
  yearSavedKg: z.number(),
  vegKgPerDay: z.number(),
  mixedKgPerDay: z.number(),
  weights: mealCounts,
  organicShare: z.number(),
  /** Saved CO2 as flights from Munich (one way, per person). */
  compare: z.strictObject({ label: z.string(), factor: z.number() }).nullable(),
});
type MealsDashboardResponse = z.output<typeof mealsDashboardResponse>;

/** Public (anreise/app.py's /api/dashboard/verpflegung): guest counts per day only, nothing personal. */
@Controller("api/dashboard")
export class MealsDashboardController {
  constructor(private readonly nutrition: NutritionService) {}

  @Get("meals")
  @Public()
  @ResponseSchema(mealsDashboardResponse)
  get(): MealsDashboardResponse {
    const data = this.nutrition.get();
    return {
      ...data,
      today: data.today && { ...data.today },
      mealsToDate: { ...data.mealsToDate },
      weights: { ...data.weights },
      compare: compare(data.savedKg * 1000, FLIGHT_COMPARISONS),
    };
  }

  @Get("verpflegung")
  @Public()
  @Redirect("/api/dashboard/meals", 301)
  legacyPath(): void {
    // handled by @Redirect
  }
}
