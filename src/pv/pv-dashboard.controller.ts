import { Controller, Get } from "@nestjs/common";
import { z } from "zod";

import { Public } from "../auth/public.decorator.js";
import { ClockService } from "../common/clock/clock.service.js";
import { ResponseSchema } from "../common/validation/response-schema.decorator.js";
import { plainDate } from "../common/validation/schemas.js";
import { compare, FLIGHT_COMPARISONS } from "../commute/comparisons.js";
import { PvService } from "./pv.service.js";

const sums = z.strictObject({
  pvKwh: z.number(),
  importKwh: z.number(),
  exportKwh: z.number(),
  selfUseKwh: z.number(),
  loadKwh: z.number(),
  peakKw: z.number(),
  selfUseShare: z.number().nullable(),
  autarky: z.number().nullable(),
  days: z.number(),
  co2AvoidedKg: z.number(),
});

const monthValues = z.array(z.number().nullable()).length(12);

const pvDashboardResponse = z.strictObject({
  configured: z.boolean(),
  demo: z.boolean(),
  date: plainDate,
  year: z.number(),
  /** IANA zone the epoch-second timestamps below are shown in (the server's, not the browser's). */
  timeZone: z.string(),
  live: z
    .strictObject({
      ts: z.number(),
      pvKw: z.number(),
      loadKw: z.number().nullable(),
      gridKw: z.number().nullable(),
    })
    .nullable(),
  lastTs: z.number().nullable(),
  today: sums,
  yearTotal: sums.extend({ specificYield: z.number().nullable() }),
  monthly: monthValues,
  monthlyPrev: monthValues.nullable(),
  curve: z.array(
    z.strictObject({ t: z.number(), pvKw: z.number(), loadKw: z.number().nullable() }),
  ),
  dayStart: z.number(),
  dayEnd: z.number(),
  co2GPerKwh: z.number(),
  evKwhPer100km: z.number(),
  compare: z.strictObject({
    flights: z.strictObject({ label: z.string(), factor: z.number() }).nullable(),
    /** km an electric car could drive on this year's generation. */
    evKm: z.number().nullable(),
  }),
});
type PvDashboardResponse = z.output<typeof pvDashboardResponse>;

/** Public (anreise/app.py's /api/dashboard/pv): the building's power flows only. */
@Controller("api/dashboard")
export class PvDashboardController {
  constructor(
    private readonly pv: PvService,
    private readonly clock: ClockService,
  ) {}

  @Get("pv")
  @Public()
  @ResponseSchema(pvDashboardResponse)
  get(): PvDashboardResponse {
    const data = this.pv.overview();
    const year = data.yearTotal;
    return {
      ...data,
      timeZone: this.clock.timeZone,
      today: { ...data.today },
      yearTotal: { ...year },
      compare: {
        flights: compare(year.co2AvoidedKg * 1000, FLIGHT_COMPARISONS),
        evKm: data.evKwhPer100km ? (year.pvKwh / data.evKwhPer100km) * 100 : null,
      },
    };
  }
}
