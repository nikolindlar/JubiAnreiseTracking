import { Injectable } from "@nestjs/common";

import { ClockService } from "../common/clock/clock.service.js";
import { DatabaseService } from "../database/database.service.js";
import { baselineFactor } from "./overview.js";
import { ReceiptService } from "./receipt.service.js";
import { UndoStore } from "./undo-store.js";

/** Countdown shown on the tablet, plus a server-side buffer for the network round trip. */
export const UNDO_SECONDS = 20;
export const UNDO_GRACE_SECONDS = 10;

/** What revertArrival needs to subtract; carries no employee id and no time of day. */
export interface RevertEntry {
  readonly day: string;
  readonly modeId: number;
  readonly km: number;
  readonly co2G: number;
  readonly baselineG: number;
}

export interface BookArrivalInput {
  readonly bookingId: string;
  readonly day: string;
  readonly employeeId: number;
  readonly modeId: number;
}

export type BookArrivalResult =
  | {
      readonly ok: true;
      readonly alreadyRecorded: boolean;
      readonly undoToken: string | undefined;
      readonly undoSeconds: number;
    }
  | { readonly ok: false; readonly reason: "unknownEmployeeOrMode" | "dayNotBookable" };

class UnknownEmployeeOrModeError extends Error {}

/**
 * Books and reverts commute arrivals (anreise/db.py's record_arrival /
 * revert_arrival), with the durability and idempotency guarantees from
 * docs/reimplementation-nestjs.md §7: a booking is committed to disk (one
 * transaction, including the idempotency receipt) before it is acknowledged,
 * and a retry with the same bookingId is recognised rather than counted twice.
 */
@Injectable()
export class ArrivalService {
  constructor(
    private readonly database: DatabaseService,
    private readonly clock: ClockService,
    private readonly receipts: ReceiptService,
    private readonly undo: UndoStore,
  ) {}

  /** The tablet may be offline for a while: accept today's booking, or (once reconnected) yesterday's. */
  private isBookableDay(day: string): boolean {
    const today = this.clock.today();
    return day === today.toString() || day === today.subtract({ days: 1 }).toString();
  }

  book(input: BookArrivalInput): BookArrivalResult {
    if (!this.isBookableDay(input.day)) {
      return { ok: false, reason: "dayNotBookable" };
    }
    this.receipts.pruneOld();

    const sqlite = this.database.sqlite;
    const run = sqlite.transaction(() => {
      if (this.receipts.exists(sqlite, input.bookingId)) {
        return { alreadyRecorded: true as const, entry: undefined };
      }
      const employee = sqlite
        .prepare(
          "SELECT distance_km AS distanceKm FROM employees WHERE id = ? AND active = 1 AND distance_km > 0",
        )
        .get(input.employeeId) as { distanceKm: number } | undefined;
      const mode = sqlite
        .prepare("SELECT factor_g AS factorG FROM modes WHERE id = ? AND active = 1")
        .get(input.modeId) as { factorG: number } | undefined;
      if (!employee || !mode) {
        throw new UnknownEmployeeOrModeError();
      }
      const km = employee.distanceKm;
      const co2G = km * mode.factorG;
      const baselineG = km * baselineFactor(sqlite);
      this.receipts.record(sqlite, input.bookingId, input.day);
      sqlite
        .prepare(
          `INSERT INTO daily_totals (day, mode_id, trips, km, co2_g, baseline_g)
           VALUES (?, ?, 1, ?, ?, ?)
           ON CONFLICT(day, mode_id) DO UPDATE SET
             trips = trips + 1, km = km + excluded.km,
             co2_g = co2_g + excluded.co2_g, baseline_g = baseline_g + excluded.baseline_g`,
        )
        .run(input.day, input.modeId, km, co2G, baselineG);
      const entry: RevertEntry = { day: input.day, modeId: input.modeId, km, co2G, baselineG };
      return { alreadyRecorded: false as const, entry };
    });

    let result: ReturnType<typeof run>;
    try {
      result = run();
    } catch (error) {
      if (error instanceof UnknownEmployeeOrModeError) {
        return { ok: false, reason: "unknownEmployeeOrMode" };
      }
      throw error;
    }

    if (result.alreadyRecorded) {
      const token = this.undo.peek(input.bookingId);
      return {
        ok: true,
        alreadyRecorded: true,
        undoToken: token,
        undoSeconds: token ? UNDO_SECONDS : 0,
      };
    }
    const token = this.undo.set(input.bookingId, result.entry, UNDO_SECONDS, UNDO_GRACE_SECONDS);
    return { ok: true, alreadyRecorded: false, undoToken: token, undoSeconds: UNDO_SECONDS };
  }

  /** Undoes a booking that is still within its undo window; false if the token is unknown/expired. */
  undoBooking(bookingId: string, undoToken: string): boolean {
    const entry = this.undo.consume(bookingId, undoToken);
    if (!entry) {
      return false;
    }
    const sqlite = this.database.sqlite;
    const run = sqlite.transaction(() => {
      const changes = sqlite
        .prepare(
          `UPDATE daily_totals SET trips = trips - 1, km = km - ?, co2_g = co2_g - ?, baseline_g = baseline_g - ?
           WHERE day = ? AND mode_id = ? AND trips > 0`,
        )
        .run(entry.km, entry.co2G, entry.baselineG, entry.day, entry.modeId).changes;
      sqlite.prepare("DELETE FROM daily_totals WHERE trips <= 0").run();
      return changes === 1;
    });
    return run();
  }
}
