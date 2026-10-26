import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { ClockService } from '../common/clock/clock.service.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { Role } from './role.js';
import { UsersService } from './users.service.js';

/**
 * First start only: if no users exist yet, create one admin from
 * ANREISE_ADMIN_USERNAME/ANREISE_ADMIN_PASSWORD (anreise/app.py had no
 * equivalent: the Flask app used a shared password, not accounts). Further
 * accounts (including tablet/kiosk ones) are created via the admin Users
 * page (phase 5) or `pnpm user:create`.
 */
@Injectable()
export class AdminBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(AdminBootstrapService.name);

  constructor(
    private readonly users: UsersService,
    private readonly clock: ClockService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.users.count() > 0) {
      return;
    }
    if (!this.config.adminPassword) {
      this.logger.warn(
        'No users exist and ANREISE_ADMIN_PASSWORD is not set: nobody can log in. ' +
          'Set it and restart, or run "pnpm user:create".',
      );
      return;
    }
    await this.users.create({
      username: this.config.adminUsername,
      roles: [Role.Admin],
      password: this.config.adminPassword,
      now: this.clock.instant().toString(),
    });
    this.logger.log(`Created the first admin user "${this.config.adminUsername}".`);
  }
}
