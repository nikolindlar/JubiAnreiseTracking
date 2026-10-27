import { Controller, Get } from '@nestjs/common';
import { z } from 'zod';

import { Public } from '../auth/public.decorator.js';
import { ClockService } from './clock/clock.service.js';
import { ResponseSchema } from './validation/response-schema.decorator.js';
import { plainDate } from './validation/schemas.js';

const healthResponse = z.strictObject({
  status: z.literal('ok'),
  today: plainDate,
});
type HealthResponse = z.output<typeof healthResponse>;

@Controller('api/health')
export class HealthController {
  constructor(private readonly clock: ClockService) {}

  @Get()
  @Public()
  @ResponseSchema(healthResponse)
  health(): HealthResponse {
    return { status: 'ok', today: this.clock.today() };
  }
}
