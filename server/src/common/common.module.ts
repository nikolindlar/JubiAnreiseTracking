import { Global, Module } from '@nestjs/common';

import { ClockService } from './clock/clock.service.js';
import { HealthController } from './health.controller.js';

@Global()
@Module({
  controllers: [HealthController],
  providers: [ClockService],
  exports: [ClockService],
})
export class CommonModule {}
