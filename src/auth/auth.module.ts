import { Global, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";

import { AdminBootstrapService } from "./admin-bootstrap.service.js";
import { AuthController } from "./auth.controller.js";
import { PermissionsGuard } from "./permissions.guard.js";
import { SqliteSessionStore } from "./session-store.js";
import "./session.types.js";
import { UsersService } from "./users.service.js";

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    UsersService,
    SqliteSessionStore,
    AdminBootstrapService,
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
  exports: [UsersService, SqliteSessionStore],
})
export class AuthModule {}
