import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Redirect,
  Render,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { CsrfGuard } from "../auth/csrf.guard.js";
import { RequirePermissions } from "../auth/require-permissions.decorator.js";
import { Permission } from "../auth/role.js";
import { ClockService } from "../common/clock/clock.service.js";
import { AppError } from "../common/errors/app-errors.js";
import { RawResponse } from "../common/validation/raw-response.decorator.js";
import { ResponseSchema } from "../common/validation/response-schema.decorator.js";
import type { Translator } from "../i18n/translator.js";
import {
  asCount,
  checkPlausibility,
  fieldLabels,
  MAX_MEAL_VALUE,
  MEAL_PLAN_FIELDS,
  type MealPlanDay,
  type MealPlanField,
  summarize,
} from "./meal-fields.js";
import {
  monthLabel,
  translatePlanErrors,
  translatePlanNote,
  translatePlanWarning,
} from "./meal-plan-messages.js";
import { parseMealPlan, PlanError } from "./meal-plan-parser.js";
import { MealPlanService } from "./meal-plan.service.js";
import { dayLabel, nowWallTime, summaryView, toSummaryView, wallTime } from "./meal-plan-views.js";

const ADMIN_SECTION = "/admin#essensplan";
const FILENAME_MAX_CHARS = 200;

/** Set by the multipart onFile handler in app.factory.ts. */
const uploadedFile = z.object({ filename: z.string(), data: z.instanceof(Buffer) });
const uploadBody = z.object({ plan: uploadedFile.optional() });

const count = z.number().int().min(0).max(MAX_MEAL_VALUE);
const confirmedDay = z.object({
  day: z.string(),
  ...(Object.fromEntries(MEAL_PLAN_FIELDS.map((field) => [field, count])) as Record<
    MealPlanField,
    typeof count
  >),
});

/** One month as the preview sends it back (anreise/essensplan.py's validate): complete and in day order. */
const confirmedPlan = z
  .object({
    year: z.number().int().min(2000).max(2100),
    month: z.number().int().min(1).max(12),
    days: z.array(confirmedDay),
  })
  .transform((plan, ctx) => {
    const month = Temporal.PlainYearMonth.from({ year: plan.year, month: plan.month });
    if (plan.days.length !== month.daysInMonth) {
      ctx.issues.push({
        code: "custom",
        message: "mealPlan.validation.incompleteMonth",
        input: plan.days,
      });
      return z.NEVER;
    }
    const days: MealPlanDay[] = [];
    for (const [index, entry] of plan.days.entries()) {
      const day = month.toPlainDate({ day: index + 1 });
      if (entry.day !== day.toString()) {
        ctx.issues.push({
          code: "custom",
          message: "mealPlan.validation.incompleteMonth",
          input: entry.day,
        });
        return z.NEVER;
      }
      days.push({ ...entry, day });
    }
    return { month, days };
  });

const confirmBody = z.object({
  data: z
    .string()
    .transform((raw, ctx): unknown => {
      try {
        return JSON.parse(raw);
      } catch {
        ctx.issues.push({ code: "custom", message: "mealPlan.validation.invalidData", input: raw });
        return z.NEVER;
      }
    })
    .pipe(z.array(confirmedPlan).min(1)),
  filename: z
    .string()
    .default("")
    .transform((name) => name.slice(0, FILENAME_MAX_CHARS)),
});

/** Unknown or malformed months are a 404 (like a month that was never imported), not a validation error. */
const monthParam = z.string().transform((raw) => {
  if (!/^\d{4}-\d{2}$/.test(raw)) {
    return undefined;
  }
  try {
    return Temporal.PlainYearMonth.from(raw, { overflow: "reject" });
  } catch {
    return undefined;
  }
});

const editQuery = z.object({ changed: z.coerce.number().int().min(0).optional() });

/** "<YYYY-MM-DD>_<field>" per cell, plus the CSRF token. */
const correctionBody = z.record(z.string().regex(/^(_csrf|\d{4}-\d{2}-\d{2}_[a-z]+)$/), z.string());

const fieldView = z.strictObject({ key: z.string(), label: z.string() });

const previewViewModel = z.strictObject({
  csrf: z.string(),
  filename: z.string(),
  /** The whole file could not be read; nothing else is shown. */
  error: z.string().nullable(),
  fields: z.array(fieldView),
  sheetErrors: z.array(z.strictObject({ sheet: z.string(), message: z.string() })),
  plans: z.array(
    z.strictObject({
      label: z.string(),
      sheet: z.string(),
      notes: z.array(z.string()),
      warnings: z.array(z.string()),
      summary: summaryView,
      oldSummary: summaryView.nullable(),
      replaceNotice: z.string().nullable(),
      rows: z.array(
        z.strictObject({ label: z.string(), weekend: z.boolean(), values: z.array(z.string()) }),
      ),
    }),
  ),
  confirmLabel: z.string(),
  /** The plans as JSON for the confirm form; the server re-validates it there. */
  data: z.string(),
});
type PreviewViewModel = z.output<typeof previewViewModel>;

const editViewModel = z.strictObject({
  csrf: z.string(),
  month: z.string(),
  label: z.string(),
  filename: z.string(),
  correctedInfo: z.string().nullable(),
  error: z.string().nullable(),
  message: z.string().nullable(),
  warnings: z.array(z.string()),
  fields: z.array(fieldView),
  rows: z.array(
    z.strictObject({
      label: z.string(),
      weekend: z.boolean(),
      inputs: z.array(
        z.strictObject({ name: z.string(), value: z.string(), ariaLabel: z.string() }),
      ),
    }),
  ),
  sums: z.array(z.number()),
});
type EditViewModel = z.output<typeof editViewModel>;

/** Submitted (possibly invalid) form values of one day, before they are stored. */
interface EditedDay {
  readonly day: Temporal.PlainDate;
  readonly raw: Record<MealPlanField, string>;
}

function fieldViews(translator: Translator): z.output<typeof fieldView>[] {
  const labels = fieldLabels(translator);
  return MEAL_PLAN_FIELDS.map((key) => ({ key, label: labels[key] }));
}

/** Only the last path segment, as browsers on Windows may send a full path. */
function baseName(filename: string): string {
  return (filename.split(/[\\/]/).at(-1) ?? "").slice(0, FILENAME_MAX_CHARS);
}

/**
 * Meal plan import (anreise/app.py's /verwaltung/essensplan…): upload → preview
 * (nothing stored yet) → confirm (replaces whole months) → optional manual
 * correction per day → delete. Housekeeping has access, besides admins.
 */
@Controller("admin/meal-plans")
@RequirePermissions(Permission.MealPlanManage)
export class MealPlansController {
  constructor(
    private readonly mealPlans: MealPlanService,
    private readonly clock: ClockService,
  ) {}

  @Post()
  @UseGuards(CsrfGuard)
  @HttpCode(200)
  @Render("pages/meal-plan-preview")
  @ResponseSchema(previewViewModel)
  async upload(
    @Body({ schema: uploadBody }) body: z.output<typeof uploadBody>,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<PreviewViewModel> {
    const translator = request.translator;
    const filename = baseName(body.plan?.filename ?? "");
    const empty: PreviewViewModel = {
      csrf: reply.generateCsrf(),
      filename,
      error: null,
      fields: fieldViews(translator),
      sheetErrors: [],
      plans: [],
      confirmLabel: "",
      data: "",
    };
    if (!body.plan || !filename) {
      return { ...empty, error: translator.t("mealPlan.preview.chooseFile") };
    }
    let sheets;
    try {
      sheets = await parseMealPlan(body.plan.data, this.clock.today());
    } catch (error) {
      if (error instanceof PlanError) {
        return { ...empty, error: translatePlanErrors(translator, error.messages) };
      }
      throw error;
    }

    const plans = sheets
      .flatMap((sheet) => ("plan" in sheet ? [{ sheet: sheet.sheet, ...sheet.plan }] : []))
      .sort((a, b) => Temporal.PlainYearMonth.compare(a.month, b.month));
    const labels = plans.map((plan) => monthLabel(translator, plan.month));
    return {
      ...empty,
      sheetErrors: sheets.flatMap((sheet) =>
        "errors" in sheet
          ? [{ sheet: sheet.sheet, message: translatePlanErrors(translator, sheet.errors) }]
          : [],
      ),
      plans: plans.map((plan, index) => {
        const label = labels[index] ?? "";
        const old = this.mealPlans.days(plan.month);
        const correctedAt = wallTime(this.mealPlans.import(plan.month)?.correctedAt ?? "");
        const replaceNotice =
          old.length === 0
            ? null
            : correctedAt
              ? translator.t("mealPlan.preview.replacesCorrected", {
                  month: label,
                  date: translator.formatDate(correctedAt, { dateStyle: "medium" }),
                })
              : translator.t("mealPlan.preview.replaces", { month: label });
        return {
          label,
          sheet: plan.sheet,
          notes: plan.notes.map((note) => translatePlanNote(translator, note)),
          warnings: plan.warnings.map((warning) => translatePlanWarning(translator, warning)),
          summary: toSummaryView(summarize(plan.days)),
          oldSummary: old.length > 0 ? toSummaryView(summarize(old)) : null,
          replaceNotice,
          rows: plan.days.map((day) => ({
            ...dayLabel(translator, day.day),
            values: MEAL_PLAN_FIELDS.map((field) => (day[field] ? String(day[field]) : "")),
          })),
        };
      }),
      confirmLabel:
        plans.length > 0
          ? translator.t("mealPlan.preview.confirm", { months: translator.formatList(labels) })
          : "",
      data:
        plans.length > 0
          ? JSON.stringify(
              plans.map((plan) => ({
                year: plan.month.year,
                month: plan.month.month,
                days: plan.days.map((day) => ({ ...day, day: day.day.toString() })),
              })),
            )
          : "",
    };
  }

  @Post("confirm")
  @UseGuards(CsrfGuard)
  @Redirect(ADMIN_SECTION)
  confirm(@Body({ schema: confirmBody }) body: z.output<typeof confirmBody>): void {
    const now = nowWallTime(this.clock.now());
    for (const plan of body.data) {
      this.mealPlans.save(plan.month, plan.days, body.filename, now);
    }
  }

  @Get(":month")
  @Render("pages/meal-plan-edit")
  @ResponseSchema(editViewModel)
  edit(
    @Param("month", { schema: monthParam }) month: Temporal.PlainYearMonth | undefined,
    @Query({ schema: editQuery }) query: z.output<typeof editQuery>,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): EditViewModel {
    const key = this.importedMonth(month);
    const t = request.translator.t;
    const message =
      query.changed === undefined
        ? null
        : query.changed === 0
          ? t("mealPlan.edit.noChanges")
          : query.changed === 1
            ? t("mealPlan.edit.savedOne")
            : t("mealPlan.edit.savedMany", { count: query.changed });
    const days = this.mealPlans.days(key);
    return this.editView(request.translator, reply.generateCsrf(), key, {
      days: days.map((day) => ({
        day: day.day,
        raw: Object.fromEntries(
          MEAL_PLAN_FIELDS.map((field) => [field, day[field] === 0 ? "" : String(day[field])]),
        ) as Record<MealPlanField, string>,
      })),
      valid: days,
      error: null,
      message,
    });
  }

  // Not @Render: success redirects (POST-redirect-GET), invalid values re-render the form with what was typed.
  @Post(":month")
  @UseGuards(CsrfGuard)
  @RawResponse()
  async correct(
    @Param("month", { schema: monthParam }) month: Temporal.PlainYearMonth | undefined,
    @Body({ schema: correctionBody }) body: z.output<typeof correctionBody>,
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const key = this.importedMonth(month);
    const translator = request.translator;
    const labels = fieldLabels(translator);
    const edited: EditedDay[] = [];
    const valid: MealPlanDay[] = [];
    const invalid: string[] = [];
    for (const { day } of this.mealPlans.days(key)) {
      const raw = Object.fromEntries(
        MEAL_PLAN_FIELDS.map((field) => [field, body[`${day.toString()}_${field}`] ?? ""]),
      ) as Record<MealPlanField, string>;
      const values = {} as Record<MealPlanField, number>;
      for (const field of MEAL_PLAN_FIELDS) {
        const value = asCount(raw[field]);
        if (value === null) {
          invalid.push(
            translator.t("mealPlan.edit.invalidItem", { field: labels[field], day: day.day }),
          );
        } else {
          values[field] = value;
        }
      }
      edited.push({ day, raw });
      if (Object.keys(values).length === MEAL_PLAN_FIELDS.length) {
        valid.push({ day, ...values });
      }
    }
    if (invalid.length === 0) {
      const changed = this.mealPlans.correct(key, valid, nowWallTime(this.clock.now()));
      // Nest's Fastify adapter pre-sets a 2xx status; redirect() only defaults to 302 when none is set.
      await reply.redirect(`/admin/meal-plans/${key.toString()}?changed=${changed}`, 302);
      return;
    }
    const viewModel = this.editView(translator, reply.generateCsrf(), key, {
      days: edited,
      valid,
      error: translator.t("mealPlan.edit.notSaved", { items: invalid.join(", ") }),
      message: null,
    });
    await reply.code(200).view("pages/meal-plan-edit", editViewModel.parse(viewModel));
  }

  @Post(":month/delete")
  @UseGuards(CsrfGuard)
  @Redirect(ADMIN_SECTION)
  delete(@Param("month", { schema: monthParam }) month: Temporal.PlainYearMonth | undefined): void {
    if (!month) {
      throw new AppError(404, "notFound");
    }
    this.mealPlans.delete(month);
  }

  private importedMonth(month: Temporal.PlainYearMonth | undefined): Temporal.PlainYearMonth {
    if (!month || !this.mealPlans.import(month)) {
      throw new AppError(404, "notFound");
    }
    return month;
  }

  private editView(
    translator: Translator,
    csrf: string,
    month: Temporal.PlainYearMonth,
    state: {
      days: readonly EditedDay[];
      valid: readonly MealPlanDay[];
      error: string | null;
      message: string | null;
    },
  ): EditViewModel {
    const imported = this.mealPlans.import(month);
    const correctedAt = wallTime(imported?.correctedAt ?? "");
    const labels = fieldLabels(translator);
    const sums = summarize(state.valid);
    return {
      csrf,
      month: month.toString(),
      label: monthLabel(translator, month),
      filename: imported?.filename ?? "",
      correctedInfo: correctedAt
        ? translator.t("mealPlan.edit.correctedAt", {
            date: translator.formatDate(correctedAt, { dateStyle: "medium" }),
            time: translator.formatDate(correctedAt, { timeStyle: "short" }),
          })
        : null,
      error: state.error,
      message: state.message,
      warnings: state.error
        ? []
        : checkPlausibility(state.valid).map((warning) =>
            translatePlanWarning(translator, warning),
          ),
      fields: fieldViews(translator),
      rows: state.days.map(({ day, raw }) => {
        const { label, weekend } = dayLabel(translator, day);
        return {
          label,
          weekend,
          inputs: MEAL_PLAN_FIELDS.map((field) => ({
            name: `${day.toString()}_${field}`,
            value: raw[field],
            ariaLabel: translator.t("mealPlan.edit.cellLabel", {
              field: labels[field],
              day: day.day,
            }),
          })),
        };
      }),
      sums: MEAL_PLAN_FIELDS.map((field) => sums[field]),
    };
  }
}
