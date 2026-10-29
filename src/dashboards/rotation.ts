import type { Settings } from "../settings/settings.service.js";

export type DashboardPage = "commute" | "meals" | "pv";

const DASHBOARD_PATHS: Record<DashboardPage, string> = {
  commute: "/dashboard/commute",
  meals: "/dashboard/meals",
  pv: "/dashboard/pv",
};

/**
 * Rotation order for the reception screen (anreise/app.py's dashboards()).
 * The PV dashboard only joins the rotation once a PV source is configured.
 */
export function rotationPages(settings: Pick<Settings, "pvSource">): DashboardPage[] {
  const pages: DashboardPage[] = ["commute", "meals"];
  if (settings.pvSource.trim()) {
    pages.push("pv");
  }
  return pages;
}

export interface ScreenContext {
  rotateSeconds: number;
  nextPage: DashboardPage;
  nextUrl: string;
}

/**
 * The page a reception screen switches to next, and the countdown for it.
 * The countdown only runs when the page was opened with `?reception`
 * (`?empfang` also works, see dashboards.controller.ts), matching
 * anreise/app.py's screen_context.
 */
export function screenContext(
  current: DashboardPage,
  settings: Pick<Settings, "pvSource" | "screenRotationSeconds">,
  reception: boolean,
): ScreenContext {
  const pages = rotationPages(settings);
  const order = pages.includes(current) ? pages : [...pages, current];
  const nextPage = order[(order.indexOf(current) + 1) % order.length] as DashboardPage;
  return {
    rotateSeconds: reception ? Math.max(0, settings.screenRotationSeconds) : 0,
    nextPage,
    nextUrl: `${DASHBOARD_PATHS[nextPage]}?reception=1`,
  };
}
