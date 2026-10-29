import { Controller, Get, Res } from "@nestjs/common";
import type { FastifyReply } from "fastify";

import { RequirePermissions } from "../auth/require-permissions.decorator.js";
import { Permission } from "../auth/role.js";
import { RawResponse } from "../common/validation/raw-response.decorator.js";
import { dailyRows } from "../commute/overview.js";
import { DatabaseService } from "../database/database.service.js";

/** German spreadsheet convention: ";" delimiter, "," decimal separator. */
function germanDecimal(value: number, digits: number): string {
  return value.toFixed(digits).replace(".", ",");
}

/** CSV export (anreise/app.py's /verwaltung/export.csv): one row per (day, mode), never filtered by the privacy threshold. */
@Controller("admin/export.csv")
export class ExportController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  @RequirePermissions(Permission.ExportRead)
  @RawResponse()
  download(@Res() reply: FastifyReply): void {
    const header = ["Tag", "Verkehrsmittel", "Anreisen", "km", "CO2 kg", "CO2 kg alle mit Auto"];
    const lines = [header.join(";")];
    for (const row of dailyRows(this.database.sqlite)) {
      lines.push(
        [
          row.day,
          row.mode,
          String(row.trips),
          germanDecimal(row.km, 1),
          germanDecimal(row.co2G / 1000, 2),
          germanDecimal(row.baselineG / 1000, 2),
        ].join(";"),
      );
    }
    // Leading BOM so Excel detects UTF-8 (anreise/app.py does the same).
    reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", "attachment; filename=anreise-co2.csv")
      .send(`﻿${lines.join("\n")}`);
  }
}
