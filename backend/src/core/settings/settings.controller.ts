import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ResponseMessage } from '../../common/http/response-message.decorator';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { UpdateCompanySettingDto } from './dto/update-company-setting.dto';
import { SettingsService, type CompanySettingView } from './settings.service';

@ApiTags('settings')
@ApiBearerAuth()
@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @RequirePermissions('settings.read')
  @Get('company')
  get(): Promise<CompanySettingView> {
    return this.settings.get();
  }

  @RequirePermissions('settings.manage')
  @Patch('company')
  @ResponseMessage('Pengaturan perusahaan disimpan')
  update(@Body() dto: UpdateCompanySettingDto): Promise<CompanySettingView> {
    return this.settings.update(dto);
  }
}
