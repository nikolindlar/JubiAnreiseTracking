import type { TFunction } from "i18next";

import type { Locale } from "./locales.js";

export type TranslationParams = Record<string, unknown>;
type DateLike =
  | Temporal.PlainDate
  | Temporal.PlainDateTime
  | Temporal.ZonedDateTime
  | Temporal.PlainYearMonth;

/**
 * Translation and formatting for one locale. The methods are arrow functions,
 * so they can be handed to templates as plain functions.
 */
export class Translator {
  private readonly numberFormats = new Map<string, Intl.NumberFormat>();

  constructor(
    readonly locale: Locale,
    private readonly fixedT: TFunction,
    private readonly hasKey: (key: string) => boolean,
  ) {}

  /** Translate a key. An array is a fallback chain: the first existing key wins. */
  readonly t = (key: string | readonly string[], params?: TranslationParams): string =>
    this.fixedT(key as string | string[], params ?? {});

  readonly exists = (key: string): boolean => this.hasKey(key);

  readonly formatNumber = (value: number, options: Intl.NumberFormatOptions = {}): string => {
    const cacheKey = JSON.stringify(options);
    let format = this.numberFormats.get(cacheKey);
    if (!format) {
      format = new Intl.NumberFormat(this.locale, options);
      this.numberFormats.set(cacheKey, format);
    }
    return format.format(value);
  };

  readonly formatDate = (
    value: DateLike,
    options: Intl.DateTimeFormatOptions = { dateStyle: "long" },
  ): string => value.toLocaleString(this.locale, options);

  /** "A, B und C" */
  readonly formatList = (values: readonly string[]): string =>
    new Intl.ListFormat(this.locale, { type: "conjunction" }).format(values);

  /** Decimal separator of the locale, e.g. for CSV export. */
  get decimalSeparator(): string {
    return this.formatNumber(1.5).charAt(1);
  }
}
