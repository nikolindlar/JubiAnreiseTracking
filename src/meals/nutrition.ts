import type { Settings } from "../settings/settings.service.js";
import { type Meal, MEALS, type MealPlanValues, NO_MEAT_ALTERNATIVE } from "./meal-fields.js";

export type MealCounts = Record<Meal, number>;

export type NutritionSettings = Pick<
  Settings,
  | "mealsDaysPerYear"
  | "mealsClosedMonths"
  | "mealsOrganicShare"
  | "mealsVegKgPerDay"
  | "mealsMixedKgPerDay"
  | "mealsWeightBreakfast"
  | "mealsWeightLunch"
  | "mealsWeightPacks"
  | "mealsWeightDinner"
  | "mealsWeightSnack"
  | "mealsWeightCoffee"
  | "mealsWeightCake"
>;

export interface NutritionInput {
  readonly settings: NutritionSettings;
  readonly today: Temporal.PlainDate;
  /** Month numbers of today's year with an imported plan. */
  readonly plannedMonths: ReadonlySet<number>;
  /** Stored plan days of today's year, keyed by "YYYY-MM-DD". */
  readonly plannedDays: ReadonlyMap<string, MealPlanValues>;
}

export interface Nutrition {
  readonly year: number;
  readonly openToday: boolean;
  /** Today's guests per meal, null when nobody is expected (closed month or an empty plan day). */
  readonly today: (MealCounts & { readonly estimated: boolean }) | null;
  readonly plannedMonths: number[];
  /** At least one day up to today was estimated (no plan for its month). */
  readonly estimatedToDate: boolean;
  readonly openDaysTotal: number;
  readonly openDaysToDate: number;
  readonly daysPerYear: number;
  readonly daysPerOpenDay: number;
  readonly mealsToDate: MealCounts;
  readonly mealCountToDate: number;
  /** Catering days (2,000 kcal) up to today, i.e. meals weighted by their share of a day. */
  readonly daysToDate: number;
  readonly vegKg: number;
  readonly mixedKg: number;
  readonly savedKg: number;
  readonly yearMealCount: number;
  readonly yearDays: number;
  readonly yearSavedKg: number;
  readonly vegKgPerDay: number;
  readonly mixedKgPerDay: number;
  /** Share of a catering day per meal, in percent. */
  readonly weights: MealCounts;
  readonly organicShare: number;
}

function zero(): MealCounts {
  return { breakfast: 0, lunch: 0, packs: 0, coffee: 0, cake: 0, dinner: 0, snack: 0 };
}

function total(counts: MealCounts): number {
  return MEALS.reduce((sum, meal) => sum + counts[meal], 0);
}

/** Share of a catering day per meal, in percent (negative settings count as 0). */
export function mealWeights(settings: NutritionSettings): MealCounts {
  return {
    breakfast: Math.max(0, settings.mealsWeightBreakfast),
    lunch: Math.max(0, settings.mealsWeightLunch),
    packs: Math.max(0, settings.mealsWeightPacks),
    coffee: Math.max(0, settings.mealsWeightCoffee),
    cake: Math.max(0, settings.mealsWeightCake),
    dinner: Math.max(0, settings.mealsWeightDinner),
    snack: Math.max(0, settings.mealsWeightSnack),
  };
}

/**
 * Running counter for the meals dashboard (anreise/db.py's nutrition). Months
 * with an imported plan count day by day; all other open months are estimated:
 * the yearly value spread evenly over the open days (per guest one breakfast,
 * one packed lunch and one dinner).
 */
export function nutrition({
  settings,
  today,
  plannedMonths,
  plannedDays,
}: NutritionInput): Nutrition {
  const closed = new Set(settings.mealsClosedMonths);
  const year = today.year;
  const weights = mealWeights(settings);
  const vegPerDay = settings.mealsVegKgPerDay;
  const mixedPerDay = settings.mealsMixedKgPerDay;

  const firstDay = Temporal.PlainDate.from({ year, month: 1, day: 1 });
  const allDays: Temporal.PlainDate[] = [];
  for (let day = firstDay; day.year === year; day = day.add({ days: 1 })) {
    allDays.push(day);
  }
  const isPast = (day: Temporal.PlainDate) => Temporal.PlainDate.compare(day, today) <= 0;
  const openDays = allDays.filter((day) => !closed.has(day.month));
  const openDaysTotal = openDays.length;
  const openDaysToDate = openDays.filter(isPast).length;
  const perDay = openDaysTotal ? settings.mealsDaysPerYear / openDaysTotal : 0;

  const toDate = zero();
  const wholeYear = zero();
  let todayMeals: Nutrition["today"] = null;
  let estimatedToDate = false;
  for (const day of allDays) {
    let meals: MealCounts | undefined;
    let estimated = false;
    if (plannedMonths.has(day.month)) {
      const planned = plannedDays.get(day.toString());
      meals = zero();
      if (planned) {
        for (const meal of MEALS) {
          meals[meal] = planned[meal];
        }
      }
    } else if (!closed.has(day.month)) {
      meals = { ...zero(), breakfast: perDay, packs: perDay, dinner: perDay };
      estimated = true;
    }
    if (meals) {
      for (const meal of MEALS) {
        wholeYear[meal] += meals[meal];
        if (isPast(day)) {
          toDate[meal] += meals[meal];
        }
      }
      if (isPast(day) && estimated) {
        estimatedToDate = true;
      }
    }
    if (day.equals(today)) {
      todayMeals = meals && total(meals) ? { ...meals, estimated } : null;
    }
  }

  // Catering days: meals weighted by their share of a 2,000 kcal day
  const cateringDays = (counts: MealCounts, meals: readonly Meal[]) =>
    meals.reduce((sum, meal) => sum + (counts[meal] * weights[meal]) / 100, 0);
  const mainMeals = MEALS.filter((meal) => !NO_MEAT_ALTERNATIVE.includes(meal));
  const co2 = (counts: MealCounts) => {
    const same = cateringDays(counts, NO_MEAT_ALTERNATIVE) * vegPerDay;
    const main = cateringDays(counts, mainMeals);
    return { veg: main * vegPerDay + same, mixed: main * mixedPerDay + same };
  };
  const sinceJanuary = co2(toDate);
  const projected = co2(wholeYear);

  return {
    year,
    openToday: todayMeals !== null,
    today: todayMeals,
    plannedMonths: [...plannedMonths].sort((a, b) => a - b),
    estimatedToDate,
    openDaysTotal,
    openDaysToDate,
    daysPerYear: settings.mealsDaysPerYear,
    daysPerOpenDay: perDay,
    mealsToDate: toDate,
    mealCountToDate: total(toDate),
    daysToDate: cateringDays(toDate, MEALS),
    vegKg: sinceJanuary.veg,
    mixedKg: sinceJanuary.mixed,
    savedKg: sinceJanuary.mixed - sinceJanuary.veg,
    yearMealCount: total(wholeYear),
    yearDays: cateringDays(wholeYear, MEALS),
    yearSavedKg: projected.mixed - projected.veg,
    vegKgPerDay: vegPerDay,
    mixedKgPerDay: mixedPerDay,
    weights,
    organicShare: settings.mealsOrganicShare,
  };
}
