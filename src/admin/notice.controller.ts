import { Body, Controller, Post, Redirect, UseGuards } from "@nestjs/common";
import { z } from "zod";

import { CsrfGuard } from "../auth/csrf.guard.js";
import { RequirePermissions } from "../auth/require-permissions.decorator.js";
import { Permission } from "../auth/role.js";
import { plainDate } from "../common/validation/schemas.js";
import { NOTICE_MAX_CHARS } from "../commute/kiosk-notice.js";
import { SettingsService } from "../settings/settings.service.js";

const updateBody = z.object({
  action: z.enum(["save", "delete"]).default("save"),
  kioskNotice: z
    .string()
    .max(NOTICE_MAX_CHARS * 2)
    .default(""),
  kioskNoticeUntil: z.union([plainDate, z.literal("")]).default(""),
});

/** Kiosk notice section of /admin (anreise/app.py's /verwaltung/hinweis). */
@Controller("admin/notice")
@RequirePermissions(Permission.NoticeManage)
@UseGuards(CsrfGuard)
export class NoticeController {
  constructor(private readonly settings: SettingsService) {}

  @Post()
  @Redirect("/admin#hinweis")
  update(@Body({ schema: updateBody }) body: z.output<typeof updateBody>): void {
    if (body.action === "delete") {
      this.settings.set({ kioskNotice: "", kioskNoticeUntil: "" });
      return;
    }
    const text = body.kioskNotice.replaceAll("\r\n", "\n").trim().slice(0, NOTICE_MAX_CHARS);
    this.settings.set({
      kioskNotice: text,
      kioskNoticeUntil: body.kioskNoticeUntil === "" ? "" : body.kioskNoticeUntil.toString(),
    });
  }
}
