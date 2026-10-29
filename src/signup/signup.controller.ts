import { timingSafeEqual } from "node:crypto";

import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Redirect,
  Render,
  Req,
  Res,
} from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { Public } from "../auth/public.decorator.js";
import { ClockService } from "../common/clock/clock.service.js";
import { RawResponse } from "../common/validation/raw-response.decorator.js";
import { ResponseSchema } from "../common/validation/response-schema.decorator.js";
import { type SelfSignupError, EmployeesService } from "../employees/employees.service.js";
import { SettingsService } from "../settings/settings.service.js";

/** Constant-time token compare (anreise/app.py's hmac.compare_digest), no length-based early exit. */
function tokensMatch(expected: string, given: string): boolean {
  const expectedBuffer = Buffer.from(expected);
  const givenBuffer = Buffer.from(given);
  return (
    expectedBuffer.length === givenBuffer.length && timingSafeEqual(expectedBuffer, givenBuffer)
  );
}

/** Literal t() calls per code, so the i18n key check sees them (see employees.service.ts's addSelf). */
function translateSignupError(request: FastifyRequest, code: SelfSignupError): string {
  switch (code) {
    case "nameRequired":
      return request.translator.t("signup.errors.nameRequired");
    case "nameTooLong":
      return request.translator.t("signup.errors.nameTooLong", {
        max: EmployeesService.NAME_MAX_CHARS,
      });
    case "distanceOutOfRange":
      return request.translator.t("signup.errors.distanceOutOfRange", {
        max: EmployeesService.DISTANCE_MAX_KM,
      });
    case "nameTaken":
      return request.translator.t("signup.errors.nameTaken");
  }
}

const signupQuery = z.object({ done: z.string().optional() });

const signupViewModel = z.strictObject({
  error: z.string().optional(),
  done: z.string().optional(),
  name: z.string(),
  distanceKm: z.string(),
  nameMax: z.number(),
  distanceMax: z.number(),
});
type SignupViewModel = z.output<typeof signupViewModel>;

const signupBody = z.object({
  name: z.string().optional().default(""),
  distanceKm: z.string().optional().default(""),
});

/** Parses "24", "24,5" or "24.5"; anything else (including empty) is NaN, same as a missing value. */
function parseDistance(raw: string): number {
  return Number.parseFloat(raw.trim().replace(",", "."));
}

/**
 * The public self-signup link (anreise/app.py's /eintragen/<token>): no
 * login, token-gated, can only create a new employee row, never read or
 * change anything. The link is shown to admins on /admin and can be renewed
 * there if it leaks.
 */
@Controller("signup")
export class SignupController {
  constructor(
    private readonly settings: SettingsService,
    private readonly employees: EmployeesService,
    private readonly clock: ClockService,
  ) {}

  @Get(":token")
  @Public()
  @Render("pages/signup")
  @ResponseSchema(signupViewModel)
  page(
    @Param("token") token: string,
    @Query({ schema: signupQuery }) query: z.output<typeof signupQuery>,
  ): SignupViewModel {
    this.checkToken(token);
    return {
      done: query.done,
      name: "",
      distanceKm: "",
      nameMax: EmployeesService.NAME_MAX_CHARS,
      distanceMax: EmployeesService.DISTANCE_MAX_KM,
    };
  }

  // Not @Render: success redirects (POST-redirect-GET), failure re-renders the same form with an error.
  @Post(":token")
  @Public()
  @RawResponse()
  async submit(
    @Param("token") token: string,
    @Body({ schema: signupBody }) body: z.output<typeof signupBody>,
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    this.checkToken(token);
    const name = body.name.trim().replaceAll(/\s+/g, " ");
    const errorCode = this.employees.addSelf(
      name,
      parseDistance(body.distanceKm),
      this.clock.instant().toString(),
    );
    if (!errorCode) {
      // Nest's Fastify adapter pre-sets a 2xx status before the handler runs; redirect() only
      // falls back to 302 when no status is set yet, so the code must be given explicitly here.
      await reply.redirect(`/signup/${token}?done=${encodeURIComponent(name)}`, 302);
      return;
    }
    const viewModel: SignupViewModel = {
      error: translateSignupError(request, errorCode),
      name,
      distanceKm: body.distanceKm,
      nameMax: EmployeesService.NAME_MAX_CHARS,
      distanceMax: EmployeesService.DISTANCE_MAX_KM,
    };
    // Same reason as the redirect() call above: .view() sends with whatever status is already set.
    await reply.code(200).view("pages/signup", viewModel);
  }

  private checkToken(token: string): void {
    const expected = this.settings.get().signupToken;
    if (!expected || !tokensMatch(expected, token)) {
      throw new NotFoundException();
    }
  }
}

/** Legacy German path (anreise/app.py's /eintragen/<token>): redirects, keeping ?fertig as the new ?done. */
@Controller("eintragen")
export class LegacySignupController {
  @Get(":token")
  @Public()
  @Redirect()
  redirectToSignup(@Param("token") token: string, @Req() request: FastifyRequest): { url: string } {
    const index = request.url.indexOf("?");
    const query = index === -1 ? "" : request.url.slice(index).replace("fertig=", "done=");
    return { url: `/signup/${token}${query}` };
  }
}
