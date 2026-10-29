import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// SWC instead of esbuild: Nest's dependency injection needs decorator metadata
// (emitDecoratorMetadata), which esbuild does not emit.
export default defineConfig({
  plugins: [
    swc.vite({
      jsc: {
        target: "esnext",
        parser: { syntax: "typescript", decorators: true },
        transform: {
          legacyDecorator: true,
          decoratorMetadata: true,
          useDefineForClassFields: false,
        },
      },
    }),
  ],
  test: {
    include: ["test/**/*.spec.ts"],
    environment: "node",
    // Fixed so tests never fall back to reading/writing a secret_key file next to a database
    env: {
      ANREISE_SESSION_SECRET: "test-only-session-secret-0123456789-abcdefghijklmnopqrstuvwxyz",
    },
  },
});
