import { Module } from '@nestjs/common';
import { I18nController } from './i18n.controller';
import { TranslationService } from './translation.service';

@Module({
  controllers: [I18nController],
  providers: [TranslationService],
  exports: [TranslationService],
})
export class I18nModule {}
