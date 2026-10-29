import { applyDecorators, SerializeOptions, SetMetadata } from "@nestjs/common";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import { z } from "zod";

export const RESPONSE_SCHEMA_METADATA = "anreise:responseSchema";

/**
 * Wraps a Zod schema so it runs in the *encode* direction: handlers return
 * domain values (e.g. Temporal.PlainDate), the client receives their wire form
 * ("2026-10-01"). Nest's serializer only calls `~standard.validate`, which for
 * Zod is decode, hence this adapter.
 */
export function encodingSchema<T extends z.ZodType>(
  schema: T,
): StandardSchemaV1<z.output<T>, z.input<T>> {
  return {
    "~standard": {
      version: 1,
      vendor: "zod-encode",
      validate: (value) => {
        const result = z.safeEncode(schema, value as z.output<T>);
        return result.success ? { value: result.data } : { issues: result.error.issues };
      },
    },
  };
}

/**
 * Declares and enforces the response shape of a route: JSON bodies and the view
 * models of rendered pages. A response that does not match fails with a 500,
 * so use strict objects to catch leaked fields.
 */
export const ResponseSchema = (schema: z.ZodType) =>
  applyDecorators(
    SerializeOptions({ schema: encodingSchema(schema) }),
    SetMetadata(RESPONSE_SCHEMA_METADATA, schema),
  );
