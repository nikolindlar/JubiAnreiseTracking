import {
  Body,
  Controller,
  HttpStatus,
  Param,
  Post,
  Redirect,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { z } from "zod";

import { CsrfGuard } from "../auth/csrf.guard.js";
import { RequirePermissions } from "../auth/require-permissions.decorator.js";
import { Permission, Role } from "../auth/role.js";
import { SqliteSessionStore } from "../auth/session-store.js";
import { UsersService } from "../auth/users.service.js";
import { ClockService } from "../common/clock/clock.service.js";
import { AppError } from "../common/errors/app-errors.js";
import { checkbox, checkboxGroup, idParam } from "../common/validation/schemas.js";

const roleValue = z.enum([Role.Admin, Role.Housekeeping, Role.Kiosk]);

const createBody = z.object({
  username: z.string().trim().min(1).max(60),
  displayName: z.string().trim().max(100).default(""),
  password: z.string().min(8).max(200),
  roles: checkboxGroup(roleValue),
});

const updateBody = z.object({
  roles: checkboxGroup(roleValue),
  active: checkbox,
});

const resetPasswordBody = z.object({
  password: z.string().min(8).max(200),
});

/** Throws a translated, friendly error if a SQLite UNIQUE(username) violation bubbles up from create(). */
function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "SQLITE_CONSTRAINT_UNIQUE";
}

/**
 * Users section of /admin: create, edit roles, deactivate, reset password,
 * revoke sessions (see docs/reimplementation-nestjs.md §3 - the Flask app
 * had no equivalent, it only had two shared passwords).
 */
@Controller("admin/users")
@RequirePermissions(Permission.UsersManage)
@UseGuards(CsrfGuard)
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly sessions: SqliteSessionStore,
    private readonly clock: ClockService,
  ) {}

  @Post()
  @Redirect("/admin#users")
  async create(@Body({ schema: createBody }) body: z.output<typeof createBody>): Promise<void> {
    try {
      await this.users.create({
        username: body.username,
        displayName: body.displayName,
        password: body.password,
        roles: body.roles,
        now: this.clock.instant().toString(),
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppError(HttpStatus.BAD_REQUEST, "usernameTaken");
      }
      throw error;
    }
  }

  @Post(":id")
  @Redirect("/admin#users")
  update(
    @Param("id", { schema: idParam }) id: number,
    @Body({ schema: updateBody }) body: z.output<typeof updateBody>,
  ): void {
    this.guardLastAdmin(id, body.active, body.roles);
    this.users.setRoles(id, body.roles);
    this.users.setActive(id, body.active);
    if (!body.active) {
      this.sessions.revokeAllForUser(id);
    }
  }

  @Post(":id/reset-password")
  @Redirect("/admin#users")
  async resetPassword(
    @Param("id", { schema: idParam }) id: number,
    @Body({ schema: resetPasswordBody }) body: z.output<typeof resetPasswordBody>,
    @Req() request: FastifyRequest,
  ): Promise<void> {
    await this.users.resetPassword(id, body.password);
    // Whoever knew the old password is logged out everywhere; an admin resetting their own keeps this session
    this.sessions.revokeAllForUser(id, request.session.sessionStoreId);
  }

  @Post(":id/sessions/:idHash/revoke")
  @Redirect("/admin#users")
  revokeSession(
    @Param("id", { schema: idParam }) id: number,
    @Param("idHash") idHash: string,
  ): void {
    const owned = this.sessions.listForUser(id).some((session) => session.idHash === idHash);
    if (owned) {
      this.sessions.revoke(idHash);
    }
  }

  /** Refuses a change that would leave no active admin: nobody could then manage users again. */
  private guardLastAdmin(id: number, willBeActive: boolean, willBeRoles: readonly Role[]): void {
    const current = this.users.findById(id);
    const wasActiveAdmin = Boolean(current?.active && current.roles.includes(Role.Admin));
    const willBeActiveAdmin = willBeActive && willBeRoles.includes(Role.Admin);
    if (wasActiveAdmin && !willBeActiveAdmin && this.users.countActiveAdmins() <= 1) {
      throw new AppError(HttpStatus.BAD_REQUEST, "lastAdmin");
    }
  }
}
