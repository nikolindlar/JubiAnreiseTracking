import { SetMetadata } from '@nestjs/common';

import type { Permission } from './role.js';

export const REQUIRE_PERMISSIONS_METADATA = 'anreise:requirePermissions';

/**
 * Declares which permission(s) a route needs; the global PermissionsGuard
 * denies everything that has neither this nor @Public(), so a forgotten
 * decorator fails closed.
 */
export const RequirePermissions = (...permissions: readonly Permission[]) =>
  SetMetadata(REQUIRE_PERMISSIONS_METADATA, permissions);
