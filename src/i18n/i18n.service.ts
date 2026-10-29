import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { Injectable } from "@nestjs/common";
import i18next, { type i18n, type Resource } from "i18next";

import { LOCALES_DIR } from "../paths.js";
import { DEFAULT_LOCALE, type Locale, SUPPORTED_LOCALES } from "./locales.js";
import { Translator } from "./translator.js";

type Messages = { [key: string]: string | Messages };

/**
 * Loads locales/<locale>/*.json. Each file becomes a top-level key named after
 * the file, so locales/de/home.json with { "title": … } is the key "home.title".
 */
export function loadMessages(locale: Locale, dir = LOCALES_DIR): Messages {
  const localeDir = join(dir, locale);
  const messages: Messages = {};
  for (const file of readdirSync(localeDir)
    .filter((name) => name.endsWith(".json"))
    .sort()) {
    messages[basename(file, ".json")] = JSON.parse(
      readFileSync(join(localeDir, file), "utf8"),
    ) as Messages;
  }
  return messages;
}

/** All keys of a message tree in dot notation. */
export function flattenKeys(messages: Messages, prefix = ""): string[] {
  return Object.entries(messages).flatMap(([key, value]) =>
    typeof value === "string" ? [`${prefix}${key}`] : flattenKeys(value, `${prefix}${key}.`),
  );
}

@Injectable()
export class I18nService {
  private readonly i18n: i18n;
  private readonly translators = new Map<Locale, Translator>();

  constructor() {
    const resources: Resource = {};
    for (const locale of SUPPORTED_LOCALES) {
      resources[locale] = { translation: loadMessages(locale) };
    }
    this.i18n = i18next.createInstance();
    void this.i18n.init({
      resources,
      lng: DEFAULT_LOCALE,
      fallbackLng: DEFAULT_LOCALE,
      supportedLngs: [...SUPPORTED_LOCALES],
      initAsync: false,
      returnNull: false,
      // Templates escape their output; escaping here as well would double-escape
      interpolation: { escapeValue: false },
    });
    for (const locale of SUPPORTED_LOCALES) {
      this.translators.set(
        locale,
        new Translator(locale, this.i18n.getFixedT(locale), (key) =>
          this.i18n.exists(key, { lng: locale }),
        ),
      );
    }
  }

  translator(locale: Locale = DEFAULT_LOCALE): Translator {
    const translator = this.translators.get(locale);
    if (!translator) {
      throw new Error(`Unsupported locale: ${locale}`);
    }
    return translator;
  }
}
