import { Body, Controller, Post, Redirect, UseGuards } from '@nestjs/common';
import { z } from 'zod';

import { CsrfGuard } from '../auth/csrf.guard.js';
import { RequirePermissions } from '../auth/require-permissions.decorator.js';
import { Permission } from '../auth/role.js';
import { decimalInput } from '../common/validation/schemas.js';
import { SettingsService } from '../settings/settings.service.js';

const updateBody = z.object({
  pvSource: z.string().trim().max(100).default(''),
  pvKwp: decimalInput.pipe(z.number().min(0)).optional(),
  pvCo2GPerKwh: decimalInput.pipe(z.number().min(0)).default(344),
  pvEvKwhPer100km: decimalInput.pipe(z.number().min(0)).default(18),
});

/** PV settings section of /admin (anreise/app.py's /verwaltung/pv); the collector re-reads them on every poll. */
@Controller('admin/pv')
@RequirePermissions(Permission.PvManage)
@UseGuards(CsrfGuard)
export class PvSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Post()
  @Redirect('/admin#pv')
  update(@Body({ schema: updateBody }) body: z.output<typeof updateBody>): void {
    this.settings.set({
      pvSource: body.pvSource,
      pvKwp: body.pvKwp ? String(body.pvKwp) : '',
      pvCo2GPerKwh: body.pvCo2GPerKwh,
      pvEvKwhPer100km: body.pvEvKwhPer100km,
    });
  }
}
