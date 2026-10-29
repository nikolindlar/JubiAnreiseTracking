import { Controller, Get, Render, Req, Res } from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { RequireAnyPermission } from "../auth/require-any-permission.decorator.js";
import { hasPermission, Permission } from "../auth/role.js";
import { SqliteSessionStore } from "../auth/session-store.js";
import { UsersService } from "../auth/users.service.js";
import { ClockService } from "../common/clock/clock.service.js";
import { ResponseSchema } from "../common/validation/response-schema.decorator.js";
import { kioskNotice, NOTICE_MAX_CHARS } from "../commute/kiosk-notice.js";
import { EmployeesService } from "../employees/employees.service.js";
import { fieldLabels, MEAL_PLAN_FIELDS, summarize } from "../meals/meal-fields.js";
import { monthLabel } from "../meals/meal-plan-messages.js";
import { MealPlanService } from "../meals/meal-plan.service.js";
import { formatWallTime, summaryView, toSummaryView } from "../meals/meal-plan-views.js";
import { PvService } from "../pv/pv.service.js";
import { SettingsService } from "../settings/settings.service.js";
import { ModesService } from "./modes.service.js";

const employeeView = z.strictObject({
  id: z.number(),
  name: z.string(),
  distanceKm: z.number(),
  active: z.boolean(),
  /** Formatted date, or "" when added by an admin (anreise/db.py's employees.self_added). */
  selfAddedAt: z.string(),
});

const modeView = z.strictObject({
  id: z.number(),
  label: z.string(),
  icon: z.string(),
  factorG: z.number(),
  source: z.string(),
  active: z.boolean(),
  isBaseline: z.boolean(),
  isGreen: z.boolean(),
  isHuman: z.boolean(),
});

const settingsView = z.strictObject({
  mealsDaysPerYear: z.number(),
  mealsClosedMonths: z.array(z.number()),
  mealsOrganicShare: z.number(),
  mealsVegKgPerDay: z.number(),
  mealsMixedKgPerDay: z.number(),
  mealsWeightBreakfast: z.number(),
  mealsWeightLunch: z.number(),
  mealsWeightPacks: z.number(),
  mealsWeightDinner: z.number(),
  mealsWeightSnack: z.number(),
  mealsWeightCoffee: z.number(),
  mealsWeightCake: z.number(),
  screenRotationSeconds: z.number(),
  privacyMinTripsToday: z.number(),
  kioskNotice: z.string(),
  kioskNoticeUntil: z.string(),
  pvSource: z.string(),
  pvKwp: z.string(),
  pvCo2GPerKwh: z.number(),
  pvEvKwhPer100km: z.number(),
});

const userView = z.strictObject({
  id: z.number(),
  username: z.string(),
  displayName: z.string(),
  active: z.boolean(),
  createdAt: z.string(),
  lastLoginAt: z.string(),
  roles: z.array(z.string()),
  sessions: z.array(
    z.strictObject({
      idHash: z.string(),
      createdAt: z.string(),
      expiresAt: z.string(),
      deviceLabel: z.string(),
    }),
  ),
});

const mealImportView = z.strictObject({
  month: z.string(),
  label: z.string(),
  summary: summaryView,
  importedAt: z.string(),
  correctedAt: z.string(),
  filename: z.string(),
});

const adminViewModel = z.strictObject({
  csrf: z.string(),
  permissions: z.strictObject({
    employees: z.boolean(),
    modes: z.boolean(),
    settings: z.boolean(),
    notice: z.boolean(),
    pv: z.boolean(),
    export: z.boolean(),
    users: z.boolean(),
    mealPlan: z.boolean(),
    kiosk: z.boolean(),
  }),
  employees: z.array(employeeView),
  modes: z.array(modeView),
  settings: settingsView,
  monthLabels: z.array(z.string()).length(12),
  noticeActive: z.boolean(),
  noticeMax: z.number(),
  signupUrl: z.string(),
  users: z.array(userView),
  mealFields: z.array(z.string()),
  mealImports: z.array(mealImportView),
  pvStatus: z.strictObject({
    last: z.string(),
    fresh: z.boolean(),
    error: z.string(),
    running: z.boolean(),
  }),
});
type AdminViewModel = z.output<typeof adminViewModel>;

/** The admin page (anreise/app.py's /verwaltung): one page, sections gated by permission. */
@Controller("admin")
export class AdminController {
  constructor(
    private readonly settings: SettingsService,
    private readonly employees: EmployeesService,
    private readonly modes: ModesService,
    private readonly users: UsersService,
    private readonly sessions: SqliteSessionStore,
    private readonly clock: ClockService,
    private readonly mealPlans: MealPlanService,
    private readonly pv: PvService,
  ) {}

  /** "" stays "" (not self-added / never logged in); otherwise an Instant formatted for display. */
  private formatInstant(request: FastifyRequest, iso: string): string {
    if (!iso) {
      return "";
    }
    return request.translator.formatDate(
      Temporal.Instant.from(iso).toZonedDateTimeISO(this.clock.timeZone),
      {
        dateStyle: "short",
        timeStyle: "short",
      },
    );
  }

  @Get()
  @RequireAnyPermission()
  @Render("pages/admin")
  @ResponseSchema(adminViewModel)
  page(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): AdminViewModel {
    // Current roles, like the PermissionsGuard (which already let this request in)
    const roles = this.users.findById(request.session.userId ?? 0)?.roles ?? [];
    const settings = this.settings.get();
    const t = request.translator.t;
    const monthLabels = [
      t("admin.settings.months.1"),
      t("admin.settings.months.2"),
      t("admin.settings.months.3"),
      t("admin.settings.months.4"),
      t("admin.settings.months.5"),
      t("admin.settings.months.6"),
      t("admin.settings.months.7"),
      t("admin.settings.months.8"),
      t("admin.settings.months.9"),
      t("admin.settings.months.10"),
      t("admin.settings.months.11"),
      t("admin.settings.months.12"),
    ];
    const permissions = {
      employees: hasPermission(roles, Permission.EmployeesManage),
      modes: hasPermission(roles, Permission.ModesManage),
      settings: hasPermission(roles, Permission.SettingsManage),
      notice: hasPermission(roles, Permission.NoticeManage),
      pv: hasPermission(roles, Permission.PvManage),
      export: hasPermission(roles, Permission.ExportRead),
      users: hasPermission(roles, Permission.UsersManage),
      mealPlan: hasPermission(roles, Permission.MealPlanManage),
      kiosk: hasPermission(roles, Permission.ArrivalBook),
    };
    const { signupToken, ...settingsForView } = settings;
    return {
      csrf: reply.generateCsrf(),
      permissions,
      employees: permissions.employees
        ? this.employees.list().map((employee) => ({
            id: employee.id,
            name: employee.name,
            distanceKm: employee.distanceKm,
            active: employee.active,
            selfAddedAt: this.formatInstant(request, employee.selfAdded),
          }))
        : [],
      modes: permissions.modes
        ? this.modes.list().map((mode) => ({
            id: mode.id,
            label: mode.label,
            icon: mode.icon,
            factorG: mode.factorG,
            source: mode.source,
            active: mode.active,
            isBaseline: mode.isBaseline,
            isGreen: mode.isGreen,
            isHuman: mode.isHuman,
          }))
        : [],
      settings: settingsForView,
      monthLabels,
      noticeActive: kioskNotice(settings, this.clock.today()) !== undefined,
      noticeMax: NOTICE_MAX_CHARS,
      // request.protocol is "https" behind a trusted proxy (ANREISE_TRUST_PROXY), "http" on the LAN
      signupUrl: permissions.employees
        ? `${request.protocol}://${request.host}/signup/${signupToken}`
        : "",
      users: permissions.users
        ? this.users.list().map((user) => ({
            id: user.id,
            username: user.username,
            displayName: user.displayName,
            active: user.active,
            roles: [...user.roles],
            createdAt: this.formatInstant(request, user.createdAt),
            lastLoginAt: this.formatInstant(request, user.lastLoginAt),
            sessions: this.sessions.listForUser(user.id).map((session) => ({
              idHash: session.idHash,
              deviceLabel: session.deviceLabel,
              createdAt: this.formatInstant(request, session.createdAt),
              expiresAt: this.formatInstant(request, session.expiresAt),
            })),
          }))
        : [],
      mealFields: MEAL_PLAN_FIELDS.map((field) => fieldLabels(request.translator)[field]),
      mealImports: permissions.mealPlan
        ? this.mealPlans.imports().map((imported) => ({
            month: imported.month.toString(),
            label: monthLabel(request.translator, imported.month),
            summary: toSummaryView(summarize(this.mealPlans.days(imported.month))),
            importedAt: formatWallTime(request.translator, imported.importedAt),
            correctedAt: formatWallTime(request.translator, imported.correctedAt),
            filename: imported.filename,
          }))
        : [],
      pvStatus: permissions.pv
        ? this.pvStatusView(request)
        : { last: "", fresh: false, error: "", running: false },
    };
  }

  private pvStatusView(request: FastifyRequest): AdminViewModel["pvStatus"] {
    const status = this.pv.status();
    return {
      last: status.last ? this.formatInstant(request, status.last.toString()) : "",
      fresh: status.fresh,
      error: status.error ?? "",
      running: status.running,
    };
  }
}
