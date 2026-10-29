import { Injectable } from "@nestjs/common";
import type Database from "better-sqlite3";

import { ClockService } from "../common/clock/clock.service.js";
import { DatabaseService } from "../database/database.service.js";

/**
 * Booking idempotency (anreise-reimplementation-nestjs.md §7.2): the tablet
 * chooses a random bookingId per booking; the server records only
 * (bookingId, day) here, in the same transaction as the daily_totals update.
 * A retry with the same id is recognised and not counted twice. Deliberately
 * no mode, no employee, no time of day — privacy by design.
 */
@Injectable()
export class ReceiptService {
  constructor(
    private readonly database: DatabaseService,
    private readonly clock: ClockService,
  ) {}

  /** Call within the same transaction as the daily_totals write. */
  exists(sqlite: Database.Database, bookingId: string): boolean {
    return (
      sqlite.prepare("SELECT 1 FROM arrival_receipts WHERE id = ?").get(bookingId) !== undefined
    );
  }

  record(sqlite: Database.Database, bookingId: string, day: string): void {
    sqlite.prepare("INSERT INTO arrival_receipts (id, day) VALUES (?, ?)").run(bookingId, day);
  }

  /** A receipt is only needed to catch a retry of the same day's booking, so yesterday's is kept too. */
  pruneOld(): void {
    const cutoff = this.clock.today().subtract({ days: 1 }).toString();
    this.database.sqlite.prepare("DELETE FROM arrival_receipts WHERE day < ?").run(cutoff);
  }
}
