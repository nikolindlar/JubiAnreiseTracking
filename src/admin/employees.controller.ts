import { Body, Controller, Param, Post, Redirect, UseGuards } from "@nestjs/common";
import { z } from "zod";

import { CsrfGuard } from "../auth/csrf.guard.js";
import { RequirePermissions } from "../auth/require-permissions.decorator.js";
import { Permission } from "../auth/role.js";
import { checkbox, decimalInput, idParam } from "../common/validation/schemas.js";
import { EmployeesService } from "../employees/employees.service.js";
import { SettingsService } from "../settings/settings.service.js";

const addBody = z.object({
  name: z.string().trim().min(1).max(200),
  distanceKm: decimalInput.pipe(z.number().min(0)),
});

const updateBody = z.object({
  action: z.enum(["save", "delete"]).default("save"),
  name: z.string().trim().min(1).max(200),
  distanceKm: decimalInput.pipe(z.number().min(0)),
  active: checkbox,
});

/** Employees section of /admin (anreise/app.py's /verwaltung/mitarbeitende…). */
@Controller("admin/employees")
@RequirePermissions(Permission.EmployeesManage)
@UseGuards(CsrfGuard)
export class EmployeesController {
  constructor(
    private readonly employees: EmployeesService,
    private readonly settings: SettingsService,
  ) {}

  @Post()
  @Redirect("/admin#mitarbeitende")
  add(@Body({ schema: addBody }) body: z.output<typeof addBody>): void {
    this.employees.add(body.name, body.distanceKm);
  }

  @Post(":id")
  @Redirect("/admin#mitarbeitende")
  update(
    @Param("id", { schema: idParam }) id: number,
    @Body({ schema: updateBody }) body: z.output<typeof updateBody>,
  ): void {
    if (body.action === "delete") {
      this.employees.delete(id);
    } else {
      this.employees.update(id, body.name, body.distanceKm, body.active);
    }
  }

  @Post("signup-token/renew")
  @Redirect("/admin#eintragen")
  renewSignupToken(): void {
    this.settings.renewSignupToken();
  }
}
