import { Body, Controller, Param, Post, Redirect, UseGuards } from "@nestjs/common";
import { z } from "zod";

import { CsrfGuard } from "../auth/csrf.guard.js";
import { RequirePermissions } from "../auth/require-permissions.decorator.js";
import { Permission } from "../auth/role.js";
import { checkbox, decimalInput, idParam } from "../common/validation/schemas.js";
import { ModesService } from "./modes.service.js";

const updateBody = z.object({
  label: z.string().trim().min(1).max(100),
  icon: z.string().trim().max(20).default(""),
  factorG: decimalInput.pipe(z.number().min(0)),
  source: z.string().trim().max(200).default(""),
  active: checkbox,
  isBaseline: checkbox,
  isGreen: checkbox,
  isHuman: checkbox,
});

/** Modes/factors section of /admin (anreise/app.py's /verwaltung/verkehrsmittel/…). */
@Controller("admin/modes")
@RequirePermissions(Permission.ModesManage)
@UseGuards(CsrfGuard)
export class ModesController {
  constructor(private readonly modes: ModesService) {}

  @Post(":id")
  @Redirect("/admin#verkehrsmittel")
  update(
    @Param("id", { schema: idParam }) id: number,
    @Body({ schema: updateBody }) body: z.output<typeof updateBody>,
  ): void {
    this.modes.update(id, body);
  }
}
