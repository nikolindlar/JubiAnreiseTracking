import cookie from '@fastify/cookie';
import csrfProtection from '@fastify/csrf-protection';
import session from '@fastify/session';
import type { FastifyInstance } from 'fastify';

import type { AppConfig } from '../config/app-config.js';
import type { SqliteSessionStore } from './session-store.js';

export const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
export const KIOSK_SESSION_MS = 400 * 24 * 60 * 60 * 1000;

/**
 * Cookie, session (own SQLite store, see session-store.ts) and CSRF
 * protection. Form bodies are parsed by Nest's Fastify adapter itself
 * (registerParserMiddleware), no separate @fastify/formbody needed. Must run
 * before the Nest routes are reached, so this is called from
 * app.factory.ts's configureApp, the same way registerI18nHooks is.
 */
export async function registerAuthPlugins(
  fastify: FastifyInstance,
  config: AppConfig,
  store: SqliteSessionStore,
): Promise<void> {
  await fastify.register(cookie);
  await fastify.register(session, {
    secret: config.sessionSecret,
    cookieName: 'anreiseSession',
    rolling: true,
    saveUninitialized: false,
    cookie: {
      // Default until a successful login sets the role-specific lifetime (see auth.controller.ts)
      maxAge: TWELVE_HOURS_MS,
      httpOnly: true,
      sameSite: 'lax',
      secure: 'auto',
      path: '/',
    },
    store,
  });
  await fastify.register(csrfProtection, { sessionPlugin: '@fastify/session' });
}
