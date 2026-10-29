import { Controller, Get, Render, Res } from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { z } from "zod";

import { RequirePermissions } from "../auth/require-permissions.decorator.js";
import { Permission } from "../auth/role.js";
import { ClockService } from "../common/clock/clock.service.js";
import { ResponseSchema } from "../common/validation/response-schema.decorator.js";
import { plainDate } from "../common/validation/schemas.js";
import { DatabaseService } from "../database/database.service.js";
import { SettingsService } from "../settings/settings.service.js";
import { kioskNotice } from "./kiosk-notice.js";

const kioskViewModel = z.strictObject({
  employees: z.array(z.strictObject({ id: z.number(), name: z.string() })),
  modes: z.array(z.strictObject({ id: z.number(), label: z.string(), icon: z.string() })),
  notice: z.string().optional(),
  today: plainDate,
  csrf: z.string(),
});
type KioskViewModel = z.output<typeof kioskViewModel>;

/** The tablet booking page (anreise/app.py's /erfassung). */
@Controller("kiosk")
export class KioskController {
  constructor(
    private readonly database: DatabaseService,
    private readonly settings: SettingsService,
    private readonly clock: ClockService,
  ) {}

  @Get()
  @RequirePermissions(Permission.ArrivalBook)
  @Render("pages/kiosk")
  @ResponseSchema(kioskViewModel)
  page(@Res({ passthrough: true }) reply: FastifyReply): KioskViewModel {
    const employees = this.database.sqlite
      .prepare(
        "SELECT id, name FROM employees WHERE active = 1 AND distance_km > 0 ORDER BY name COLLATE NOCASE",
      )
      .all() as { id: number; name: string }[];
    const modes = this.database.sqlite
      .prepare("SELECT id, label, icon FROM modes WHERE active = 1 ORDER BY sort")
      .all() as { id: number; label: string; icon: string }[];
    return {
      employees,
      modes,
      notice: kioskNotice(this.settings.get(), this.clock.today()),
      today: this.clock.today(),
      csrf: reply.generateCsrf(),
    };
  }
}
