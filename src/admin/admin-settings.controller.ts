import { Body, Controller, Post, Redirect, UseGuards } from "@nestjs/common";
import { z } from "zod";

import { CsrfGuard } from "../auth/csrf.guard.js";
import { RequirePermissions } from "../auth/require-permissions.decorator.js";
import { Permission } from "../auth/role.js";
import { checkboxGroup, decimalInput } from "../common/validation/schemas.js";
import { SettingsService } from "../settings/settings.service.js";

const percentage = decimalInput.pipe(z.number().min(0).max(100));
const nonNegative = decimalInput.pipe(z.number().min(0));

const updateBody = z.object({
  mealsDaysPerYear: nonNegative,
  mealsOrganicShare: percentage,
  mealsVegKgPerDay: nonNegative,
  mealsMixedKgPerDay: nonNegative,
  mealsWeightBreakfast: percentage,
  mealsWeightLunch: percentage,
  mealsWeightPacks: percentage,
  mealsWeightDinner: percentage,
  mealsWeightSnack: percentage,
  mealsWeightCoffee: percentage,
  mealsWeightCake: percentage,
  // Checkbox group, one box per calendar month (value = month number); at least one must stay open.
  closedMonths: checkboxGroup(z.coerce.number().int().min(1).max(12))
    .transform((months: number[]) => [...new Set(months)].sort((a, b) => a - b))
    .pipe(z.array(z.number()).max(11, "admin.settings.errors.allMonthsClosed")),
  screenRotationSeconds: decimalInput.pipe(z.number().int().min(0)),
  privacyMinTripsToday: decimalInput.pipe(z.number().int().min(0)),
});

/** Meals/reception/privacy settings section of /admin (anreise/app.py's /verwaltung/einstellungen). */
@Controller("admin/settings")
@RequirePermissions(Permission.SettingsManage)
@UseGuards(CsrfGuard)
export class AdminSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Post()
  @Redirect("/admin#einstellungen")
  update(@Body({ schema: updateBody }) body: z.output<typeof updateBody>): void {
    this.settings.set({
      mealsDaysPerYear: body.mealsDaysPerYear,
      mealsOrganicShare: body.mealsOrganicShare,
      mealsVegKgPerDay: body.mealsVegKgPerDay,
      mealsMixedKgPerDay: body.mealsMixedKgPerDay,
      mealsWeightBreakfast: body.mealsWeightBreakfast,
      mealsWeightLunch: body.mealsWeightLunch,
      mealsWeightPacks: body.mealsWeightPacks,
      mealsWeightDinner: body.mealsWeightDinner,
      mealsWeightSnack: body.mealsWeightSnack,
      mealsWeightCoffee: body.mealsWeightCoffee,
      mealsWeightCake: body.mealsWeightCake,
      mealsClosedMonths: body.closedMonths,
      screenRotationSeconds: body.screenRotationSeconds,
      privacyMinTripsToday: body.privacyMinTripsToday,
    });
  }
}
