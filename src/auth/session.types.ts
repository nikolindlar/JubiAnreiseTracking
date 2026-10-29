declare module "fastify" {
  interface Session {
    userId?: number;
    username?: string;
    /** ISO instant of the login, for the admin session's absolute lifetime (see PermissionsGuard). */
    loginAt?: string;
    /** Set at login from the User-Agent header, shown on the admin Users "sessions per device" list. */
    deviceLabel?: string;
  }
}

// A module, so the block above augments fastify's types instead of replacing them
export {};
