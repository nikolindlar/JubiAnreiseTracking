import { Body, Controller, Get, Post, Query, Redirect, Render, Res, UseGuards } from "@nestjs/common";
import { minutes, seconds, Throttle, ThrottlerGuard } from "@nestjs/throttler";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { ClockService } from "../common/clock/clock.service.js";
import { ResponseSchema } from "../common/validation/response-schema.decorator.js";
import { isKioskOnly, KIOSK_SESSION_MS, TWELVE_HOURS_MS } from "./auth.fastify.js";
import { Public } from "./public.decorator.js";
import { RequirePermissions } from "./require-permissions.decorator.js";
import { landingPage } from "./role.js";
import { UsersService } from "./users.service.js";

const SAME_ORIGIN = "http://app.invalid";

/**
 * Only an in-app path is a safe redirect target; anything else is an open-redirect risk. Resolved with the
 * URL parser, like a browser would: it reads "/\evil.example" or "/<tab>/evil.example" as "//evil.example".
 * Returns the normalized path, so no backslash or control character reaches the Location header.
 */
function safeNext(next: string): string | undefined {
  if (!next.startsWith("/")) {
    return undefined;
  }
  try {
    const url = new URL(next, SAME_ORIGIN);
    return url.origin === SAME_ORIGIN ? `${url.pathname}${url.search}${url.hash}` : undefined;
  } catch {
    return undefined;
  }
}

const loginQuery = z.object({
  next: z.string().optional().default(""),
  error: z.string().optional(),
});

const loginViewModel = z.strictObject({
  csrf: z.string(),
  next: z.string(),
  invalidCredentials: z.boolean(),
});
type LoginViewModel = z.output<typeof loginViewModel>;

const loginBody = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
  next: z.string().optional().default(""),
});

@Controller()
export class AuthController {
  constructor(
    private readonly users: UsersService,
    private readonly clock: ClockService,
  ) {}

  @Get("/login")
  @Public()
  @Render("pages/login")
  @ResponseSchema(loginViewModel)
  loginPage(
    @Query({ schema: loginQuery }) query: z.output<typeof loginQuery>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): LoginViewModel {
    return {
      csrf: reply.generateCsrf(),
      next: query.next,
      invalidCredentials: query.error === "1",
    };
  }

  @Post("/login")
  @Public()
  @Throttle({
    short: {
      ttl: seconds(3),
      limit: 1,
    },
    medium: {
      ttl: minutes(5),
      limit: 5,
    },
    long: {
      ttl: minutes(30),
      limit: 10,
    },
  })
  // Only here, not as APP_GUARD: the module's default tiers would also throttle the kiosk and dashboards
  @UseGuards(ThrottlerGuard)
  @Redirect("/login")
  async login(
    @Body({ schema: loginBody }) body: z.output<typeof loginBody>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<{ url: string }> {
    const request = reply.request as FastifyRequest;
    const user = await this.users.verifyLogin(body.username, body.password);
    if (!user) {
      return { url: `/login?error=1&next=${encodeURIComponent(body.next)}` };
    }
    await request.session.regenerate();
    const now = this.clock.instant().toString();
    // No roles in the session: the PermissionsGuard reads them from the database on every request
    request.session.userId = user.id;
    request.session.username = user.username;
    request.session.loginAt = now;
    request.session.deviceLabel = String(request.headers["user-agent"] ?? "").slice(0, 120);
    request.session.options({
      maxAge: isKioskOnly(user.roles) ? KIOSK_SESSION_MS : TWELVE_HOURS_MS,
    });
    this.users.recordLogin(user.id, now);
    return { url: safeNext(body.next) ?? landingPage(user.roles) };
  }

  @Post("/logout")
  @RequirePermissions()

  @Redirect("/login")
  async logout(@Res({ passthrough: true }) reply: FastifyReply): Promise<{ url: string }> {
    const request = reply.request as FastifyRequest;
    await request.session.destroy();
    return { url: "/login" };
  }
}
