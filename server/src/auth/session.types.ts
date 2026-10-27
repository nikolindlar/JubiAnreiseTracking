import type { Role } from './role.js';

declare module 'fastify' {
  interface Session {
    userId?: number;
    username?: string;
    roles?: Role[];
    /** Set at login from the User-Agent header, shown on the admin Users "sessions per device" list. */
    deviceLabel?: string;
  }
}
