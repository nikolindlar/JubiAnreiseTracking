import helmet from '@fastify/helmet';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import nunjucks from 'nunjucks';

import { AppModule } from './app.module.js';
import { registerAuthPlugins } from './auth/auth.fastify.js';
import { SqliteSessionStore } from './auth/session-store.js';
import { APP_CONFIG, type AppConfig } from './config/app-config.js';
import { registerI18nHooks } from './i18n/i18n.fastify.js';
import { I18nService } from './i18n/i18n.service.js';
import { PUBLIC_DIR, VENDOR_DIRS, VIEWS_DIR } from './paths.js';

/**
 * Fastify without request logging: the server must not write access logs
 * (privacy, see README). Errors are still logged by the exception filter.
 */
export function createAdapter(): FastifyAdapter {
  return new FastifyAdapter({ logger: false, bodyLimit: 5 * 1024 * 1024 });
}

/** Everything that is not a Nest module: Fastify plugins, assets, view engine. Shared with the tests. */
export async function configureApp(app: NestFastifyApplication): Promise<void> {
  const config = app.get<AppConfig>(APP_CONFIG);

  // Before the view engine, see registerI18nHooks
  registerI18nHooks(app.getHttpAdapter().getInstance(), app.get(I18nService));
  await registerAuthPlugins(app.getHttpAdapter().getInstance(), config, app.get(SqliteSessionStore));

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        // Served over plain HTTP on the LAN
        upgradeInsecureRequests: null,
      },
    },
    strictTransportSecurity: false,
  });

  app.useStaticAssets({ root: PUBLIC_DIR, prefix: '/static/' });
  app.useStaticAssets({
    root: VENDOR_DIRS.bootstrap,
    prefix: '/static/vendor/bootstrap/',
    decorateReply: false,
  });
  app.useStaticAssets({ root: VENDOR_DIRS.uplot, prefix: '/static/vendor/uplot/', decorateReply: false });

  app.setViewEngine({
    engine: { nunjucks },
    templates: VIEWS_DIR,
    viewExt: 'njk',
    production: config.production,
    options: { autoescape: true, throwOnUndefined: true, noCache: !config.production },
  });

  app.enableShutdownHooks();
}

export async function createApp(): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, createAdapter());
  await configureApp(app);
  return app;
}
