import { METHOD_METADATA, PATH_METADATA, REDIRECT_METADATA } from "@nestjs/common/constants.js";
import { ModulesContainer } from "@nestjs/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { RAW_RESPONSE_METADATA } from "../src/common/validation/raw-response.decorator.js";
import { RESPONSE_SCHEMA_METADATA } from "../src/common/validation/response-schema.decorator.js";
import { createTestApp, type TestApp } from "./helpers/test-app.js";

describe("conventions", () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  it("every route declares its response with @ResponseSchema (or is a redirect or @RawResponse)", () => {
    const controllers = [...t.app.get(ModulesContainer).values()].flatMap((module) => [
      ...module.controllers.values(),
    ]);
    const routes: string[] = [];
    const missing: string[] = [];
    for (const wrapper of controllers) {
      const prototype = Object.getPrototypeOf(wrapper.instance) as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(prototype)) {
        const handler = prototype[name];
        if (
          typeof handler !== "function" ||
          Reflect.getMetadata(METHOD_METADATA, handler) === undefined
        ) {
          continue;
        }
        const route = `${wrapper.name}.${name} (${String(Reflect.getMetadata(PATH_METADATA, handler))})`;
        routes.push(route);
        if (
          !Reflect.getMetadata(RESPONSE_SCHEMA_METADATA, handler) &&
          !Reflect.getMetadata(REDIRECT_METADATA, handler) &&
          !Reflect.getMetadata(RAW_RESPONSE_METADATA, handler)
        ) {
          missing.push(route);
        }
      }
    }
    expect(routes.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });
});
