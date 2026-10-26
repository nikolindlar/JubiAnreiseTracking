import type { Role } from './role.js';

declare module 'fastify' {
  interface Session {
    userId?: number;
    username?: string;
    roles?: Role[];
  }
}
