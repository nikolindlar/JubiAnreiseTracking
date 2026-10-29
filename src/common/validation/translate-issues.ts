import type { StandardSchemaV1 } from "@standard-schema/spec";

import type { Translator } from "../../i18n/translator.js";

export interface TranslatedIssue {
  path: string;
  message: string;
}

/** Zod issue codes whose message depends on what was checked (string length, number, array size …). */
const CODES_BY_ORIGIN = new Set(["too_small", "too_big"]);

type ZodLikeIssue = StandardSchemaV1.Issue & {
  code?: string;
  origin?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  keys?: string[];
  format?: string;
};

function camelCase(code: string): string {
  return code.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function issueKey(issue: ZodLikeIssue, translator: Translator): string {
  // Custom issues carry their translation key as message (see schemas.ts)
  if (translator.exists(issue.message)) {
    return issue.message;
  }
  if (issue.code) {
    const name = camelCase(issue.code);
    const candidates = CODES_BY_ORIGIN.has(issue.code)
      ? [`validation.${name}.${issue.origin ?? "default"}`, `validation.${name}.default`]
      : [`validation.${name}`];
    const found = candidates.find((key) => translator.exists(key));
    if (found) {
      return found;
    }
  }
  return "validation.invalid";
}

function formatBound(
  value: number | bigint | undefined,
  translator: Translator,
): string | undefined {
  return value === undefined ? undefined : translator.formatNumber(Number(value));
}

function issuePath(issue: StandardSchemaV1.Issue): string {
  return (issue.path ?? [])
    .map((segment) => String(typeof segment === "object" ? segment.key : segment))
    .join(".");
}

export function translateIssues(
  issues: readonly StandardSchemaV1.Issue[],
  translator: Translator,
): TranslatedIssue[] {
  return issues.map((raw) => {
    const issue = raw as ZodLikeIssue;
    return {
      path: issuePath(issue),
      message: translator.t(issueKey(issue, translator), {
        minimum: formatBound(issue.minimum, translator),
        maximum: formatBound(issue.maximum, translator),
        keys: issue.keys?.join(", "),
        format: issue.format,
      }),
    };
  });
}
