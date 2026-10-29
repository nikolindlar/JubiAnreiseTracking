import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { errorCodeForStatus } from "../src/common/errors/app-errors.js";
import { flattenKeys, I18nService, loadMessages } from "../src/i18n/i18n.service.js";
import { resolveLocale } from "../src/i18n/locale-resolver.js";
import { SUPPORTED_LOCALES } from "../src/i18n/locales.js";
import { PROJECT_ROOT, PUBLIC_DIR, VIEWS_DIR } from "../src/paths.js";

function filesIn(dir: string, extension: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(extension))
    .map((name) => join(dir, name));
}

const templates = filesIn(VIEWS_DIR, ".njk");
const sources = [
  ...filesIn(join(PROJECT_ROOT, "src"), ".ts"),
  ...filesIn(PUBLIC_DIR, ".js"),
  ...templates,
];

/** Statically visible keys: t('…'), t("…") and the lists passed to clientMessages([…]). */
function usedKeys(source: string): string[] {
  const keys = [...source.matchAll(/\bt\(\s*['"]([\w.]+)['"]/g)].map((m) => m[1] ?? "");
  for (const list of source.matchAll(/clientMessages\(\[([^\]]*)\]/g)) {
    keys.push(...[...(list[1] ?? "").matchAll(/['"]([\w.]+)['"]/g)].map((m) => m[1] ?? ""));
  }
  return keys;
}

/** Text a user would see that does not come from t(): template text nodes and text attributes. */
function untranslatedText(template: string): string[] {
  const withoutCode = template
    .replace(/\{#[\s\S]*?#\}/g, "")
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/\{%[\s\S]*?%\}/g, "")
    .replace(/\{\{[\s\S]*?\}\}/g, "");
  const attributes = [
    ...withoutCode.matchAll(/\b(?:alt|title|placeholder|aria-label|aria-description)="([^"]*)"/g),
  ]
    .map((m) => m[1] ?? "")
    .filter((value) => /\p{L}/u.test(value));
  const textNodes = withoutCode
    .replace(/<[^>]*>/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /\p{L}/u.test(line));
  return [...attributes, ...textNodes];
}

describe("i18n", () => {
  it("has every statically used key in every locale", () => {
    for (const locale of SUPPORTED_LOCALES) {
      const known = new Set(flattenKeys(loadMessages(locale)));
      const missing = sources.flatMap((file) =>
        usedKeys(readFileSync(file, "utf8"))
          .filter((key) => !known.has(key))
          .map((key) => `${relative(PROJECT_ROOT, file)}: ${key}`),
      );
      expect(missing, `missing keys in "${locale}"`).toEqual([]);
    }
  });

  it("has a title and message for every error code", () => {
    const translator = new I18nService().translator();
    const codes = new Set(
      [400, 401, 403, 404, 405, 410, 413, 415, 429, 500].map(errorCodeForStatus),
    );
    codes.add("validationFailed");
    for (const code of codes) {
      expect(translator.exists(`errors.${code}.title`), code).toBe(true);
      expect(translator.exists(`errors.${code}.message`), code).toBe(true);
    }
  });

  it("templates contain no literal UI text", () => {
    const offenders = templates.flatMap((file) =>
      untranslatedText(readFileSync(file, "utf8")).map(
        (text) => `${relative(PROJECT_ROOT, file)}: ${text}`,
      ),
    );
    expect(offenders).toEqual([]);
  });

  it("the literal-text check catches untranslated text", () => {
    expect(untranslatedText('<p>Heute</p><img alt="Logo"><p>{{ t("x") }}</p>')).toEqual([
      "Logo",
      "Heute",
    ]);
  });

  it("resolves the locale from Accept-Language with German as fallback", () => {
    expect(resolveLocale(undefined)).toBe("de");
    expect(resolveLocale("de-DE,de;q=0.9,en;q=0.8")).toBe("de");
    expect(resolveLocale("en-US,fr;q=0.5")).toBe("de");
  });

  it("formats numbers and dates for the locale", () => {
    const translator = new I18nService().translator("de");
    expect(translator.formatNumber(1234.5)).toBe("1.234,5");
    expect(translator.decimalSeparator).toBe(",");
    expect(translator.formatDate(Temporal.PlainDate.from("2026-10-01"))).toBe("1. Oktober 2026");
  });
});
