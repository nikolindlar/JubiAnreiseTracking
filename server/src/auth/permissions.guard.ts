import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { IS_PUBLIC_METADATA } from './public.decorator.js';
import { REQUIRE_PERMISSIONS_METADATA } from './require-permissions.decorator.js';
import { hasPermission, type Permission } from './role.js';

/**
 * Global guard: every route needs either @Public() or @RequirePermissions(...);
 * anything else is denied, so a forgotten decorator fails closed (see
 * conventions.spec.ts for the equivalent check on @ResponseSchema).
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_METADATA, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const required = this.reflector.getAllAndOverride<Permission[]>(REQUIRE_PERMISSIONS_METADATA, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const roles = request.session.roles ?? [];
    const isApi = request.url.startsWith('/api/');

    if (roles.length === 0) {
      if (isApi) {
        throw new UnauthorizedException();
      }
      const reply = context.switchToHttp().getResponse<FastifyReply>();
      void reply.redirect(`/login?next=${encodeURIComponent(request.url)}`);
      return false;
    }

    if (!required) {
      // Neither @RequirePermissions nor @Public(): fail closed on a forgotten decorator.
      // @RequirePermissions() with no arguments is "any authenticated role" (e.g. logout).
      throw new ForbiddenException();
    }
    if (!required.every((permission) => hasPermission(roles, permission))) {
      throw new ForbiddenException();
    }
    return true;
  }
}
