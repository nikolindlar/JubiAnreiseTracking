import nunjucks from "nunjucks";

import type { Translator } from "./translator.js";

/** JSON that is safe inside <script type="application/json">. */
export function scriptJson(value: unknown): nunjucks.runtime.SafeString {
  const json = JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
  return new nunjucks.runtime.SafeString(json);
}

/**
 * Helpers every template gets (via reply.locals). View models stay plain,
 * schema-validated data; all text and formatting comes from here.
 */
export function viewHelpers(translator: Translator) {
  return {
    locale: translator.locale,
    t: translator.t,
    fmtNumber: translator.formatNumber,
    fmtDate: translator.formatDate,
    /** Data for a page's client script, as JSON for <script type="application/json">. */
    json: scriptJson,
    /** The translated subset of keys a page's client script needs, as JSON. */
    clientMessages: (keys: readonly string[]) =>
      scriptJson(Object.fromEntries(keys.map((key) => [key, translator.t(key)]))),
  };
}

export type ViewHelpers = ReturnType<typeof viewHelpers>;
