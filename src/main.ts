import "reflect-metadata";

import { createApp } from "./app.factory.js";
import { APP_CONFIG, type AppConfig } from "./config/app-config.js";

// Local .env for development; variables already set in the environment win
try {
  process.loadEnvFile(".env");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
    throw error;
  }
}

const app = await createApp();
const config = app.get<AppConfig>(APP_CONFIG);
await app.listen(config.port, config.host);
