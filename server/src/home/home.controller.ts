import { Controller, Get, Render } from '@nestjs/common';
import { z } from 'zod';

import { Public } from '../auth/public.decorator.js';
import { ClockService } from '../common/clock/clock.service.js';
import { ResponseSchema } from '../common/validation/response-schema.decorator.js';
import { plainDate } from '../common/validation/schemas.js';

// View models keep Temporal values (templates format them via fmtDate);
// JSON responses use codecs such as plainDate to send their wire form.
const homeViewModel = z.strictObject({
  today: z.instanceof(Temporal.PlainDate),
  timeZone: z.string(),
  sampleChart: z.strictObject({
    hours: z.array(z.number()),
    values: z.array(z.number()),
  }),
});
type HomeViewModel = z.output<typeof homeViewModel>;

const healthResponse = z.strictObject({
  status: z.literal('ok'),
  today: plainDate,
});
type HealthResponse = z.output<typeof healthResponse>;

/** Phase 0 placeholder page; "/" becomes a redirect to the commute dashboard in phase 4. */
@Controller()
export class HomeController {
  constructor(private readonly clock: ClockService) {}

  @Get('/')
  @Public()
  @Render('pages/home')
  @ResponseSchema(homeViewModel)
  home(): HomeViewModel {
    const hours = Array.from({ length: 25 }, (_, hour) => hour);
    return {
      today: this.clock.today(),
      timeZone: this.clock.timeZone,
      // Example bell curve, only to show that uPlot is wired up
      sampleChart: {
        hours,
        values: hours.map(
          (hour) => Math.round(Math.max(0, Math.sin(((hour - 6) / 14) * Math.PI)) * 150) / 10,
        ),
      },
    };
  }

  @Get('/api/health')
  @Public()
  @ResponseSchema(healthResponse)
  health(): HealthResponse {
    return { status: 'ok', today: this.clock.today() };
  }
}
