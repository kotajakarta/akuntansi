import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import { CreatePaymentDto, ListPaymentsQuery, UpdatePaymentDto } from './dto/payment.dto';
import { PaymentsService, type PaymentView } from './payments.service';

@ApiTags('payments')
@ApiBearerAuth()
@Controller('payments')
export class PaymentsController {
  constructor(private readonly service: PaymentsService) {}

  @RequirePermissions('finance.read')
  @Get()
  list(@Query() query: ListPaymentsQuery): Promise<Paginated<PaymentView>> {
    return this.service.list(query);
  }

  @RequirePermissions('finance.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<PaymentView> {
    return this.service.findOne(id);
  }

  @RequirePermissions('finance.payment')
  @Post()
  @ResponseMessage('Pembayaran dibuat')
  create(@Body() dto: CreatePaymentDto): Promise<PaymentView> {
    return this.service.create(dto);
  }

  @RequirePermissions('finance.payment')
  @Patch(':id')
  @ResponseMessage('Pembayaran diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePaymentDto): Promise<PaymentView> {
    return this.service.update(id, dto);
  }

  @RequirePermissions('finance.payment')
  @Delete(':id')
  @ResponseMessage('Pembayaran dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }

  @RequirePermissions('finance.payment')
  @Post(':id/post')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Pembayaran diposting')
  post(@Param('id', ParseUUIDPipe) id: string): Promise<PaymentView> {
    return this.service.post(id);
  }

  @RequirePermissions('finance.payment')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Pembayaran dibatalkan')
  cancel(@Param('id', ParseUUIDPipe) id: string): Promise<PaymentView> {
    return this.service.cancel(id);
  }
}
