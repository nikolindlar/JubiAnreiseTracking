import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { Public } from "../src/auth/public.decorator.js";
import { ResponseSchema } from "../src/common/validation/response-schema.decorator.js";
import { decimalInput, idParam, plainDate } from "../src/common/validation/schemas.js";
import { createTestApp, type TestApp } from "./helpers/test-app.js";

const bookingBody = z.strictObject({
  name: z.string().min(2),
  distanceKm: decimalInput.pipe(z.number().min(0)),
  day: plainDate,
});
const bookingResponse = z.strictObject({
  name: z.string(),
  distanceKm: z.number(),
  day: plainDate,
  dayOfWeek: z.number(),
});
const listQuery = z.strictObject({ limit: z.coerce.number().int().max(50).default(10) });

@Controller("api/test")
class ValidationTestController {
  @Post("bookings")
  @Public()
  @ResponseSchema(bookingResponse)
  create(@Body({ schema: bookingBody }) body: z.output<typeof bookingBody>) {
    // body.day is a Temporal.PlainDate here, decoded by the pipe
    return { ...body, dayOfWeek: body.day.dayOfWeek };
  }

  @Get("items/:id")
  @Public()
  @ResponseSchema(z.strictObject({ id: z.number() }))
  item(@Param("id", { schema: idParam }) id: number) {
    return { id };
  }

  @Get("items")
  @Public()
  @ResponseSchema(z.strictObject({ limit: z.number() }))
  list(@Query({ schema: listQuery }) query: z.output<typeof listQuery>) {
    return query;
  }

  @Get("leak")
  @Public()
  @ResponseSchema(z.strictObject({ visible: z.string() }))
  leak() {
    return { visible: "yes", employeeId: 7 };
  }
}

describe("request and response validation", () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ controllers: [ValidationTestController] });
  });
  afterAll(() => t.close());

  it("decodes a valid body into domain values and encodes the response", async () => {
    const res = await t.inject({
      method: "POST",
      url: "/api/test/bookings",
      payload: { name: "Niko", distanceKm: "12,5", day: "2026-10-01" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ name: "Niko", distanceKm: 12.5, day: "2026-10-01", dayOfWeek: 4 });
  });

  it("rejects an invalid body with translated issues", async () => {
    const res = await t.inject({
      method: "POST",
      url: "/api/test/bookings",
      payload: { name: "N", distanceKm: "-3", day: "2026-02-30", extra: true },
    });
    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.code).toBe("validationFailed");
    expect(body.message).toBe("Bitte die markierten Angaben prüfen.");
    expect(body.issues).toEqual(
      expect.arrayContaining([
        { path: "name", message: "Mindestens 2 Zeichen." },
        { path: "distanceKm", message: "Muss mindestens 0 sein." },
        { path: "day", message: "Ungültiges Datum (erwartet: JJJJ-MM-TT)." },
        { path: "", message: "Unbekannte Felder: extra." },
      ]),
    );
  });

  it("validates and coerces route params", async () => {
    expect((await t.inject({ method: "GET", url: "/api/test/items/42" })).json()).toEqual({
      id: 42,
    });
    const res = await t.inject({ method: "GET", url: "/api/test/items/abc" });
    expect(res.statusCode).toBe(400);
    expect(res.json().issues[0].message).toBe("Ungültiger oder fehlender Wert.");
  });

  it("validates query strings with defaults", async () => {
    expect((await t.inject({ method: "GET", url: "/api/test/items" })).json()).toEqual({
      limit: 10,
    });
    const res = await t.inject({ method: "GET", url: "/api/test/items?limit=500" });
    expect(res.statusCode).toBe(400);
    expect(res.json().issues).toEqual([{ path: "limit", message: "Darf höchstens 50 sein." }]);
  });

  it("refuses to send fields the response schema does not declare", async () => {
    const res = await t.inject({ method: "GET", url: "/api/test/leak" });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain("employeeId");
    expect(res.json().code).toBe("internal");
  });
});
