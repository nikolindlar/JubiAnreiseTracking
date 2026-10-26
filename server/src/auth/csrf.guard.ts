import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * Wraps @fastify/csrf-protection's preHandler for use as a Nest guard. On
 * failure the plugin sends its own 403 reply synchronously (it never calls
 * its "next" callback), so `ok` stays false; the global exception filter's
 * `reply.sent` check then prevents Nest's own "guard returned false" handling
 * from sending a second response. Session-bound: the secret lives in
 * req.session (see auth.fastify.ts, sessionPlugin: '@fastify/session').
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const reply = context.switchToHttp().getResponse<FastifyReply>();
    const fastify = this.adapterHost.httpAdapter.getInstance();
    let ok = false;
    fastify.csrfProtection(request, reply, () => {
      ok = true;
    });
    return ok;
  }
}
