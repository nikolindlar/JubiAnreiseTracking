import { randomBytes } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { ClockService } from '../common/clock/clock.service.js';
import type { RevertEntry } from './arrival.service.js';

interface UndoRecord {
  readonly token: string;
  readonly expiresAt: Temporal.Instant;
  readonly entry: RevertEntry;
}

/**
 * Undo tokens live only in memory (anreise/app.py's app.extensions["anreise_undo"]
 * had the same property): no name, and lost on a restart, which is fine — the
 * booking itself is never lost (see ReceiptService / ArrivalService), only the
 * ability to undo it is.
 */
@Injectable()
export class UndoStore {
  private readonly records = new Map<string, UndoRecord>();

  constructor(private readonly clock: ClockService) {}

  private purgeExpired(): void {
    const now = this.clock.instant();
    for (const [bookingId, record] of this.records) {
      if (Temporal.Instant.compare(record.expiresAt, now) < 0) {
        this.records.delete(bookingId);
      }
    }
  }

  /** Issues a fresh undo token for a just-recorded booking. */
  set(bookingId: string, entry: RevertEntry, undoSeconds: number, graceSeconds: number): string {
    this.purgeExpired();
    const token = randomBytes(16).toString('base64url');
    this.records.set(bookingId, {
      token,
      expiresAt: this.clock.instant().add({ seconds: undoSeconds + graceSeconds }),
      entry,
    });
    return token;
  }

  /** For a retry of the same booking: the existing token, if it is still around and not expired. */
  peek(bookingId: string): string | undefined {
    this.purgeExpired();
    return this.records.get(bookingId)?.token;
  }

  /** Validates the token and removes the record; returns the entry to revert, or undefined. */
  consume(bookingId: string, token: string): RevertEntry | undefined {
    this.purgeExpired();
    const record = this.records.get(bookingId);
    if (!record || record.token !== token) {
      return undefined;
    }
    this.records.delete(bookingId);
    return record.entry;
  }
}
