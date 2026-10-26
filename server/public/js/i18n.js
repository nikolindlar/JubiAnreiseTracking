// Client side of i18n: the page embeds the translated keys it needs
// (<script type="application/json" id="i18n">, see clientMessages in the templates).

export const locale = document.documentElement.lang || 'de';

/** Parses a <script type="application/json"> block. */
export function readJson(id) {
  const element = document.getElementById(id);
  return element ? JSON.parse(element.textContent) : null;
}

/** t(key, params) over the embedded messages, with i18next-style {{param}} interpolation. */
export function createTranslator(messages = readJson('i18n') ?? {}) {
  return (key, params = {}) =>
    (messages[key] ?? key).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name) => String(params[name] ?? ''));
}

const numberFormats = new Map();

export function formatNumber(value, options = {}) {
  const cacheKey = JSON.stringify(options);
  if (!numberFormats.has(cacheKey)) {
    numberFormats.set(cacheKey, new Intl.NumberFormat(locale, options));
  }
  return numberFormats.get(cacheKey).format(value);
}
