import { Body, Controller, Get, Post, Query, Redirect, Render, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { ClockService } from '../common/clock/clock.service.js';
import { ResponseSchema } from '../common/validation/response-schema.decorator.js';
import { CsrfGuard } from './csrf.guard.js';
import { LoginRateLimitGuard } from './login-rate-limit.guard.js';
import { Public } from './public.decorator.js';
import { RequirePermissions } from './require-permissions.decorator.js';
import { landingPage, Role } from './role.js';
import { KIOSK_SESSION_MS, TWELVE_HOURS_MS } from './auth.fastify.js';
import { UsersService } from './users.service.js';

/** Only an in-app relative path is a safe redirect target; anything else is an open-redirect risk. */
function safeNext(next: string): string | undefined {
  return next.startsWith('/') && !next.startsWith('//') ? next : undefined;
}

const loginQuery = z.object({
  next: z.string().optional().default(''),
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
  next: z.string().optional().default(''),
});

@Controller()
export class AuthController {
  constructor(
    private readonly users: UsersService,
    private readonly clock: ClockService,
  ) {}

  @Get('/login')
  @Public()
  @Render('pages/login')
  @ResponseSchema(loginViewModel)
  loginPage(
    @Query({ schema: loginQuery }) query: z.output<typeof loginQuery>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): LoginViewModel {
    return { csrf: reply.generateCsrf(), next: query.next, invalidCredentials: query.error === '1' };
  }

  @Post('/login')
  @Public()
  @UseGuards(LoginRateLimitGuard, CsrfGuard)
  @Redirect('/login')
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
    const roles = [...user.roles];
    request.session.userId = user.id;
    request.session.username = user.username;
    request.session.roles = roles;
    request.session.deviceLabel = String(request.headers['user-agent'] ?? '').slice(0, 120);
    request.session.options({ maxAge: roles.includes(Role.Kiosk) ? KIOSK_SESSION_MS : TWELVE_HOURS_MS });
    this.users.recordLogin(user.id, this.clock.instant().toString());
    return { url: safeNext(body.next) ?? landingPage(roles) };
  }

  @Post('/logout')
  @RequirePermissions()
  @UseGuards(CsrfGuard)
  @Redirect('/login')
  async logout(@Res({ passthrough: true }) reply: FastifyReply): Promise<{ url: string }> {
    const request = reply.request as FastifyRequest;
    await request.session.destroy();
    return { url: '/login' };
  }
}
