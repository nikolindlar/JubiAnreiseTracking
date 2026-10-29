import {
  Body,
  Controller,
  Delete,
  HttpException,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { z } from "zod";

import { CsrfGuard } from "../auth/csrf.guard.js";
import { RequirePermissions } from "../auth/require-permissions.decorator.js";
import { Permission } from "../auth/role.js";
import { ResponseSchema } from "../common/validation/response-schema.decorator.js";
import { plainDate } from "../common/validation/schemas.js";
import { ArrivalService } from "./arrival.service.js";

const bookArrivalBody = z.strictObject({
  bookingId: z.string().min(1).max(64),
  day: plainDate,
  employeeId: z.coerce.number().int().positive(),
  modeId: z.coerce.number().int().positive(),
});

const bookArrivalResponse = z.strictObject({
  ok: z.literal(true),
  alreadyRecorded: z.boolean(),
  undoToken: z.string().optional(),
  undoSeconds: z.number(),
});
type BookArrivalResponse = z.output<typeof bookArrivalResponse>;

// No min length: a missing/empty token is just another value that will not match the stored one,
// so it is rejected the same way (410) as a wrong one, instead of a separate 400.
const undoArrivalBody = z.strictObject({ undoToken: z.string().default("") });
const undoArrivalResponse = z.strictObject({ ok: z.literal(true) });
type UndoArrivalResponse = z.output<typeof undoArrivalResponse>;

/**
 * Commute booking API (anreise/app.py's /api/anreise, /api/anreise/storno),
 * durable per docs/reimplementation-nestjs.md §7: a booking is committed
 * before it is acknowledged, and the client-chosen bookingId makes a retry
 * safe to repeat.
 */
@Controller("api/arrivals")
export class ArrivalsController {
  constructor(private readonly arrivals: ArrivalService) {}

  @Post()
  @RequirePermissions(Permission.ArrivalBook)
  @UseGuards(CsrfGuard)
  @ResponseSchema(bookArrivalResponse)
  book(
    @Body({ schema: bookArrivalBody }) body: z.output<typeof bookArrivalBody>,
  ): BookArrivalResponse {
    const result = this.arrivals.book({
      bookingId: body.bookingId,
      day: body.day.toString(),
      employeeId: body.employeeId,
      modeId: body.modeId,
    });
    if (!result.ok) {
      throw new HttpException("invalid", HttpStatus.BAD_REQUEST);
    }
    return {
      ok: true,
      alreadyRecorded: result.alreadyRecorded,
      undoToken: result.undoToken,
      undoSeconds: result.undoSeconds,
    };
  }

  @Delete(":bookingId")
  @RequirePermissions(Permission.ArrivalBook)
  @UseGuards(CsrfGuard)
  @ResponseSchema(undoArrivalResponse)
  undo(
    @Param("bookingId", { schema: z.string().min(1).max(64) }) bookingId: string,
    @Body({ schema: undoArrivalBody }) body: z.output<typeof undoArrivalBody>,
  ): UndoArrivalResponse {
    if (!this.arrivals.undoBooking(bookingId, body.undoToken)) {
      throw new HttpException("gone", HttpStatus.GONE);
    }
    return { ok: true };
  }
}
