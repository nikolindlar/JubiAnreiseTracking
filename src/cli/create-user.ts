import "reflect-metadata";

import { NestFactory } from "@nestjs/core";

import { AppModule } from "../app.module.js";
import { isRole, Role } from "../auth/role.js";
import { UsersService } from "../auth/users.service.js";
import { ClockService } from "../common/clock/clock.service.js";

/** `pnpm user:create -- <username> <password> <role>[,<role>...]` (phase 2's CLI, see docs/reimplementation-nestjs.md §3). */
function usageError(message: string): never {
  console.error(message);
  console.error("Usage: pnpm user:create -- <username> <password> <role>[,<role>...]");
  console.error(`Roles: ${Object.values(Role).join(", ")}`);
  process.exit(1);
}

async function main(): Promise<void> {
  const [username, password, rolesArg] = process.argv.slice(2);
  if (!username || !password || !rolesArg) {
    usageError("Missing arguments.");
  }
  const roles = rolesArg.split(",").map((role) => role.trim());
  const invalid = roles.filter((role) => !isRole(role));
  if (invalid.length > 0) {
    usageError(`Unknown role(s): ${invalid.join(", ")}`);
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const users = app.get(UsersService);
    const clock = app.get(ClockService);
    if (users.findByUsername(username)) {
      console.error(`User "${username}" already exists.`);
      process.exitCode = 1;
      return;
    }
    const user = await users.create({
      username,
      password,
      roles: roles as Role[],
      now: clock.instant().toString(),
    });
    console.log(`Created user "${user.username}" with role(s) ${user.roles.join(", ")}.`);
  } finally {
    await app.close();
  }
}

await main();
