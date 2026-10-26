/** Locales with a folder in locales/. Adding a language = adding a folder and its code here. */
export const SUPPORTED_LOCALES = ['de'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'de';

export function isLocale(value: string): value is Locale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}
