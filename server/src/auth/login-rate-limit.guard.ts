import { type CanActivate, type ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

import { ClockService } from '../common/clock/clock.service.js';

const WINDOW = { minutes: 5 } as const;
const MAX_ATTEMPTS = 10;

interface Bucket {
  count: number;
  windowStart: Temporal.Instant;
}

/**
 * Sliding-window limit per source IP on POST /login, so a credential-stuffing
 * script cannot brute-force a password. Deliberately a plain in-memory guard
 * rather than @fastify/rate-limit: Nest's Fastify integration has no clean way
 * to attach a Fastify-route-scoped plugin to a single controller method.
 */
@Injectable()
export class LoginRateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly clock: ClockService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const now = this.clock.instant();
    const key = request.ip;
    const bucket = this.buckets.get(key);
    if (!bucket || Temporal.Instant.compare(now, bucket.windowStart.add(WINDOW)) >= 0) {
      this.buckets.set(key, { count: 1, windowStart: now });
      return true;
    }
    bucket.count += 1;
    if (bucket.count > MAX_ATTEMPTS) {
      throw new HttpException('Too many login attempts', HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }
}
