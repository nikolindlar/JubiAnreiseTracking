import { Global, Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { DatabaseService } from './database.service.js';

@Global()
@Module({
  providers: [
    {
      provide: DatabaseService,
      useFactory: (config: AppConfig) => new DatabaseService(config.dbPath),
      inject: [APP_CONFIG],
    },
  ],
  exports: [DatabaseService],
})
export class DatabaseModule {}
