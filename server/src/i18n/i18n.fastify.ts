import type { FastifyInstance } from 'fastify';

import type { I18nService } from './i18n.service.js';
import { resolveLocale } from './locale-resolver.js';
import type { Translator } from './translator.js';
import { viewHelpers } from './view-helpers.js';

declare module 'fastify' {
  interface FastifyRequest {
    translator: Translator;
  }
  interface FastifyReply {
    locals: Record<string, unknown>;
  }
}

/**
 * Resolves the locale for every request (also for 404s, which never reach a
 * Nest handler) and puts the template helpers into reply.locals, which
 * @fastify/view merges into the data of every rendered template.
 *
 * Must be called before the view engine is registered: @fastify/view only adds
 * its own (empty) reply.locals when no "locals" decorator exists yet.
 */
export function registerI18nHooks(fastify: FastifyInstance, i18n: I18nService): void {
  fastify.decorateRequest('translator', null as unknown as Translator);
  fastify.decorateReply('locals', null as unknown as Record<string, unknown>);
  fastify.addHook('onRequest', async (request, reply) => {
    request.translator = i18n.translator(resolveLocale(request.headers['accept-language']));
    reply.locals = viewHelpers(request.translator);
  });
}
