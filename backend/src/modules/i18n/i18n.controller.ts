import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthenticatedOnly } from '../../core/auth/decorators/authenticated-only.decorator';
import { TranslateTextsDto } from './dto/translate.dto';
import { TranslationService, type TranslateResult } from './translation.service';

@ApiTags('i18n')
@ApiBearerAuth()
@Controller('i18n')
export class I18nController {
  constructor(private readonly translation: TranslationService) {}

  @AuthenticatedOnly()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('translate')
  @HttpCode(HttpStatus.OK)
  translate(@Body() dto: TranslateTextsDto): Promise<TranslateResult> {
    return this.translation.translateBatch(dto);
  }
}
