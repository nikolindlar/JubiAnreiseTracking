import { Controller, Get, Query, Redirect, Render, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { z } from "zod";

import { Public } from "../auth/public.decorator.js";
import { ResponseSchema } from "../common/validation/response-schema.decorator.js";
import { SettingsService } from "../settings/settings.service.js";
import { type DashboardPage, screenContext } from "./rotation.js";

const dashboardQuery = z.object({
  reception: z.string().optional(),
  empfang: z.string().optional(),
});
type DashboardQuery = z.output<typeof dashboardQuery>;

const dashboardViewModel = z.strictObject({
  /** The reception screen (?reception): no navigation links, just the rotation. */
  reception: z.boolean(),
  rotateSeconds: z.number(),
  nextUrl: z.string(),
  nextName: z.string(),
});
type DashboardViewModel = z.output<typeof dashboardViewModel>;

/** The original query string, so "/" and the legacy paths forward ?reception / ?empfang unchanged. */
function queryString(req: FastifyRequest): string {
  const index = req.url.indexOf("?");
  return index === -1 ? "" : req.url.slice(index);
}

/** The translated display name of a dashboard page, as literal t() calls so the i18n key check sees them. */
function pageName(req: FastifyRequest, page: DashboardPage): string {
  switch (page) {
    case "commute":
      return req.translator.t("dashboards.commute.name");
    case "meals":
      return req.translator.t("dashboards.meals.name");
    case "pv":
      return req.translator.t("dashboards.pv.name");
  }
}

/**
 * Public dashboard pages (anreise/app.py's dashboard_travel/dashboard_meals/dashboard_pv)
 * and the reception screen's auto-rotation between them. The pages poll their data from
 * GET /api/dashboard/commute (src/commute/dashboard.controller.ts) and
 * GET /api/dashboard/meals (src/meals/meals-dashboard.controller.ts); PV gets its API in
 * phase 7 - until then its page says so.
 */
@Controller()
export class DashboardsController {
  constructor(private readonly settings: SettingsService) {}

  @Get("/")
  @Public()
  @Redirect()
  root(@Req() req: FastifyRequest): { url: string } {
    return { url: `/dashboard/commute${queryString(req)}` };
  }

  @Get("/dashboard/anreise")
  @Public()
  @Redirect("", 301)
  legacyCommutePath(@Req() req: FastifyRequest): { url: string } {
    return { url: `/dashboard/commute${queryString(req)}` };
  }

  @Get("/dashboard/verpflegung")
  @Public()
  @Redirect("", 301)
  legacyMealsPath(@Req() req: FastifyRequest): { url: string } {
    return { url: `/dashboard/meals${queryString(req)}` };
  }

  @Get("/ernaehrung")
  @Public()
  @Redirect("", 301)
  legacyNutritionPath(@Req() req: FastifyRequest): { url: string } {
    return { url: `/dashboard/meals${queryString(req)}` };
  }

  @Get("/dashboard/commute")
  @Public()
  @Render("pages/dashboard-commute")
  @ResponseSchema(dashboardViewModel)
  commute(
    @Query({ schema: dashboardQuery }) query: DashboardQuery,
    @Req() req: FastifyRequest,
  ): DashboardViewModel {
    return this.page("commute", query, req);
  }

  @Get("/dashboard/meals")
  @Public()
  @Render("pages/dashboard-meals")
  @ResponseSchema(dashboardViewModel)
  meals(
    @Query({ schema: dashboardQuery }) query: DashboardQuery,
    @Req() req: FastifyRequest,
  ): DashboardViewModel {
    return this.page("meals", query, req);
  }

  @Get("/dashboard/pv")
  @Public()
  @Render("pages/dashboard-pv")
  @ResponseSchema(dashboardViewModel)
  pv(
    @Query({ schema: dashboardQuery }) query: DashboardQuery,
    @Req() req: FastifyRequest,
  ): DashboardViewModel {
    return this.page("pv", query, req);
  }

  private page(
    current: DashboardPage,
    query: DashboardQuery,
    req: FastifyRequest,
  ): DashboardViewModel {
    const reception = query.reception !== undefined || query.empfang !== undefined;
    const context = screenContext(current, this.settings.get(), reception);
    return {
      reception,
      rotateSeconds: context.rotateSeconds,
      nextUrl: context.nextUrl,
      nextName: pageName(req, context.nextPage),
    };
  }
}
