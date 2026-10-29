import { z } from "zod";

/**
 * Shared Zod building blocks. Custom issue messages are translation keys
 * (see translate-issues.ts).
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_YEAR_MONTH = /^\d{4}-\d{2}$/;

/** "YYYY-MM-DD" ⇄ Temporal.PlainDate */
export const plainDate = z.codec(
  z.string().regex(ISO_DATE, "validation.invalidDate"),
  z.instanceof(Temporal.PlainDate),
  {
    decode: (value, ctx) => {
      try {
        return Temporal.PlainDate.from(value, { overflow: "reject" });
      } catch {
        ctx.issues.push({ code: "custom", message: "validation.invalidDate", input: value });
        return z.NEVER;
      }
    },
    encode: (date) => date.toString(),
  },
);

/** "YYYY-MM" ⇄ Temporal.PlainYearMonth (meal plan months) */
export const yearMonth = z.codec(
  z.string().regex(ISO_YEAR_MONTH, "validation.invalidYearMonth"),
  z.instanceof(Temporal.PlainYearMonth),
  {
    decode: (value, ctx) => {
      try {
        return Temporal.PlainYearMonth.from(value, { overflow: "reject" });
      } catch {
        ctx.issues.push({ code: "custom", message: "validation.invalidYearMonth", input: value });
        return z.NEVER;
      }
    },
    encode: (month) => month.toString(),
  },
);

/** Number input that also accepts a decimal comma ("12,5"). Range checks go in a following .pipe(). */
export const decimalInput = z.union([z.number(), z.string()]).transform((value, ctx) => {
  const number = typeof value === "number" ? value : Number(value.trim().replace(",", "."));
  if ((typeof value === "string" && value.trim() === "") || !Number.isFinite(number)) {
    ctx.issues.push({ code: "custom", message: "validation.invalidNumber", input: value });
    return z.NEVER;
  }
  return number;
});

/** HTML checkbox: present (any non-empty value) means checked. */
export const checkbox = z
  .string()
  .optional()
  .transform((value) => value !== undefined && value !== "");

/** Positive integer from a route parameter or form field. */
export const idParam = z.coerce.number().int().positive();

/**
 * A group of same-named HTML checkboxes (only the checked ones are submitted):
 * absent, a single value, or several values depending on how many are checked.
 * Normalizes to an array before `valueSchema` validates each entry.
 */
export function checkboxGroup<T extends z.ZodType>(
  valueSchema: T,
): z.ZodType<z.output<T>[], unknown> {
  return z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((value, ctx): z.output<T>[] => {
      const raw = value === undefined ? [] : Array.isArray(value) ? value : [value];
      const parsed: z.output<T>[] = [];
      for (const item of raw) {
        const result = valueSchema.safeParse(item);
        if (result.success) {
          parsed.push(result.data as z.output<T>);
        } else {
          for (const issue of result.error.issues) {
            ctx.issues.push({ ...issue, input: item } as never);
          }
        }
      }
      return parsed;
    });
}
