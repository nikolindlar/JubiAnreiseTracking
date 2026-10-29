import { SetMetadata } from "@nestjs/common";

export const RAW_RESPONSE_METADATA = "anreise:rawResponse";

/**
 * Marks a route that sends a non-JSON, non-view body by writing to the
 * reply directly (e.g. a CSV download), so it has no view model to declare
 * with @ResponseSchema. See conventions.spec.ts for the enforcement this opts out of.
 */
export const RawResponse = () => SetMetadata(RAW_RESPONSE_METADATA, true);
