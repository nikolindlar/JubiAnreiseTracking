import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { IS_PUBLIC_METADATA } from './public.decorator.js';
import { REQUIRE_ANY_PERMISSION_METADATA } from './require-any-permission.decorator.js';
import { REQUIRE_PERMISSIONS_METADATA } from './require-permissions.decorator.js';
import { ADMIN_PERMISSIONS, hasAnyPermission, hasPermission, type Permission } from './role.js';
import { UsersService } from './users.service.js';

/**
 * Global guard: every route needs either @Public() or @RequirePermissions(...);
 * anything else is denied, so a forgotten decorator fails closed (see
 * conventions.spec.ts for the equivalent check on @ResponseSchema). Also
 * locks out a deactivated user immediately, even on an otherwise still-valid
 * session (revoking a specific session is done separately, see
 * SqliteSessionStore.revoke, for "kill this one device" from the admin UI).
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly users: UsersService,
  ) {}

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
    const requireAny = this.reflector.getAllAndOverride<boolean>(REQUIRE_ANY_PERMISSION_METADATA, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const isApi = request.url.startsWith('/api/');
    const userId = request.session.userId;
    const roles = userId !== undefined && this.users.findById(userId)?.active ? request.session.roles ?? [] : [];

    if (roles.length === 0) {
      if (isApi) {
        throw new UnauthorizedException();
      }
      const reply = context.switchToHttp().getResponse<FastifyReply>();
      void reply.redirect(`/login?next=${encodeURIComponent(request.url)}`);
      return false;
    }

    if (requireAny) {
      if (!hasAnyPermission(roles, ADMIN_PERMISSIONS)) {
        throw new ForbiddenException();
      }
      return true;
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
