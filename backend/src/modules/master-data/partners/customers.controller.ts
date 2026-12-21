import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import type { Customer } from '../../../generated/prisma/client';
import { CreateCustomerDto, CustomerTermsDto, ListPartnersQuery, UpdateCustomerDto } from './dto/partner.dto';
import { CustomersService } from './customers.service';

@ApiTags('customers')
@ApiBearerAuth()
@Controller('customers')
export class CustomersController {
  constructor(private readonly service: CustomersService) {}

  @RequirePermissions('master.read')
  @Get()
  list(@Query() query: ListPartnersQuery): Promise<Paginated<Customer>> {
    return this.service.list(query);
  }

  @RequirePermissions('master.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<Customer> {
    return this.service.findOne(id);
  }

  @RequirePermissions('customers.manage')
  @Post()
  @ResponseMessage('Customer dibuat')
  create(@Body() dto: CreateCustomerDto): Promise<Customer> {
    return this.service.create(dto);
  }

  @RequirePermissions('customers.manage')
  @Patch(':id')
  @ResponseMessage('Customer diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCustomerDto): Promise<Customer> {
    return this.service.update(id, dto);
  }

  @RequirePermissions('customers.terms')
  @Patch(':id/terms')
  @ResponseMessage('Termin customer diperbarui')
  updateTerms(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CustomerTermsDto): Promise<Customer> {
    return this.service.updateTerms(id, dto);
  }

  @RequirePermissions('customers.manage')
  @Delete(':id')
  @ResponseMessage('Customer dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }
}
