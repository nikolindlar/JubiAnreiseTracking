import { Controller, Get, Redirect } from "@nestjs/common";
import { z } from "zod";

import { Public } from "../auth/public.decorator.js";
import { ResponseSchema } from "../common/validation/response-schema.decorator.js";
import { plainDate } from "../common/validation/schemas.js";
import { type CommuteDashboard, CommuteDashboardService } from "./dashboard.service.js";

const totals = z.strictObject({
  trips: z.number(),
  km: z.number(),
  co2G: z.number(),
  baselineG: z.number(),
  avgGPerKm: z.number().nullable(),
  savedG: z.number(),
});

const comparison = z.strictObject({ label: z.string(), factor: z.number() }).nullable();

const commuteDashboardResponse = z.strictObject({
  date: plainDate,
  year: z.number(),
  minTripsToday: z.number(),
  monthly: z.array(z.strictObject({ month: z.number(), avgGPerKm: z.number().nullable() })),
  prevYear: z.strictObject({
    year: z.number(),
    avgGPerKm: z.number().nullable(),
    trips: z.number(),
  }),
  today: totals.extend({ hidden: z.boolean() }),
  yearTotal: totals.extend({ greenShare: z.number().nullable() }),
  staff: z.number(),
  byMode: z.array(
    z.strictObject({
      label: z.string(),
      icon: z.string(),
      isGreen: z.boolean(),
      isHuman: z.boolean(),
      trips: z.number(),
      km: z.number(),
    }),
  ),
  humanKm: z.number(),
  records: z.strictObject({
    bestDay: z.strictObject({ day: plainDate, share: z.number() }).nullable(),
    longestStreak: z.number(),
    minTrips: z.number(),
    daysCounted: z.number(),
  }),
  baselineFactorG: z.number(),
  compare: z.strictObject({ distance: comparison, human: comparison, flights: comparison }),
});
type CommuteDashboardResponse = z.output<typeof commuteDashboardResponse>;

function toResponse(data: CommuteDashboard): CommuteDashboardResponse {
  return {
    ...data,
    date: Temporal.PlainDate.from(data.date),
    byMode: [...data.byMode],
    records: {
      ...data.records,
      bestDay: data.records.bestDay && {
        day: Temporal.PlainDate.from(data.records.bestDay.day),
        share: data.records.bestDay.share,
      },
    },
  };
}

/** Public: the commute dashboard has no individual data, see the privacy threshold in overview.ts. */
@Controller("api/dashboard")
export class CommuteDashboardController {
  constructor(private readonly dashboard: CommuteDashboardService) {}

  @Get("commute")
  @Public()
  @ResponseSchema(commuteDashboardResponse)
  get(): CommuteDashboardResponse {
    return toResponse(this.dashboard.get());
  }

  @Get("anreise")
  @Public()
  @Redirect("/api/dashboard/commute", 301)
  legacyPath(): void {
    // handled by @Redirect
  }
}
