import { SetMetadata } from '@nestjs/common';

export const REQUIRE_ANY_PERMISSION_METADATA = 'anreise:requireAnyPermission';

/**
 * Declares that a route needs at least one of the "admin" permissions
 * (ADMIN_PERMISSIONS in role.ts), not every permission it might show a
 * section for. Used only by GET /admin: the page itself hides sections the
 * caller lacks permission for (see admin.controller.ts).
 */
export const RequireAnyPermission = () => SetMetadata(REQUIRE_ANY_PERMISSION_METADATA, true);
