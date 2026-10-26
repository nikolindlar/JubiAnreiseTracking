import { z } from 'zod';

/**
 * Shared Zod building blocks. Custom issue messages are translation keys
 * (see translate-issues.ts).
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_YEAR_MONTH = /^\d{4}-\d{2}$/;

/** "YYYY-MM-DD" ⇄ Temporal.PlainDate */
export const plainDate = z.codec(
  z.string().regex(ISO_DATE, 'validation.invalidDate'),
  z.instanceof(Temporal.PlainDate),
  {
    decode: (value, ctx) => {
      try {
        return Temporal.PlainDate.from(value, { overflow: 'reject' });
      } catch {
        ctx.issues.push({ code: 'custom', message: 'validation.invalidDate', input: value });
        return z.NEVER;
      }
    },
    encode: (date) => date.toString(),
  },
);

/** "YYYY-MM" ⇄ Temporal.PlainYearMonth (meal plan months) */
export const yearMonth = z.codec(
  z.string().regex(ISO_YEAR_MONTH, 'validation.invalidYearMonth'),
  z.instanceof(Temporal.PlainYearMonth),
  {
    decode: (value, ctx) => {
      try {
        return Temporal.PlainYearMonth.from(value, { overflow: 'reject' });
      } catch {
        ctx.issues.push({ code: 'custom', message: 'validation.invalidYearMonth', input: value });
        return z.NEVER;
      }
    },
    encode: (month) => month.toString(),
  },
);

/** Number input that also accepts a decimal comma ("12,5"). Range checks go in a following .pipe(). */
export const decimalInput = z.union([z.number(), z.string()]).transform((value, ctx) => {
  const number = typeof value === 'number' ? value : Number(value.trim().replace(',', '.'));
  if ((typeof value === 'string' && value.trim() === '') || !Number.isFinite(number)) {
    ctx.issues.push({ code: 'custom', message: 'validation.invalidNumber', input: value });
    return z.NEVER;
  }
  return number;
});

/** HTML checkbox: present (any non-empty value) means checked. */
export const checkbox = z
  .string()
  .optional()
  .transform((value) => value !== undefined && value !== '');

/** Positive integer from a route parameter or form field. */
export const idParam = z.coerce.number().int().positive();
