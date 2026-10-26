import { Module } from '@nestjs/common';

import { CommonModule } from './common/common.module.js';
import { validationProviders } from './common/validation/validation.providers.js';
import { ConfigModule } from './config/config.module.js';
import { HomeController } from './home/home.controller.js';
import { I18nModule } from './i18n/i18n.module.js';

@Module({
  imports: [ConfigModule, CommonModule, I18nModule],
  controllers: [HomeController],
  providers: [...validationProviders],
})
export class AppModule {}
