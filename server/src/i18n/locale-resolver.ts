import { DEFAULT_LOCALE, isLocale, type Locale } from './locales.js';

/**
 * Picks the locale for a request from the Accept-Language header. With a single
 * supported locale this always returns it; the hook exists so a user setting or
 * further languages can be added without touching the call sites.
 */
export function resolveLocale(acceptLanguage: string | undefined): Locale {
  if (!acceptLanguage) {
    return DEFAULT_LOCALE;
  }
  const candidates = acceptLanguage
    .split(',')
    .map((part) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params.find((p) => p.trim().startsWith('q='));
      return { tag: tag.toLowerCase(), quality: q ? Number(q.trim().slice(2)) : 1 };
    })
    .filter((c) => c.tag && Number.isFinite(c.quality) && c.quality > 0)
    .sort((a, b) => b.quality - a.quality);
  for (const { tag } of candidates) {
    const language = tag.split('-')[0] ?? '';
    if (isLocale(language)) {
      return language;
    }
  }
  return DEFAULT_LOCALE;
}
