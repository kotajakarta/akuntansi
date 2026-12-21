import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import type { Paginated } from '../../common/pagination/paginate';
import { ResponseMessage } from '../../common/http/response-message.decorator';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CreateUserDto } from './dto/create-user.dto';
import { ListUsersQuery } from './dto/list-users.query';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import type { UserView } from './user.presenter';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @RequirePermissions('users.read')
  @Get()
  list(@Query() query: ListUsersQuery): Promise<Paginated<UserView>> {
    return this.users.list(query);
  }

  @RequirePermissions('users.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<UserView> {
    return this.users.findOne(id);
  }

  @RequirePermissions('users.manage')
  @Post()
  @ResponseMessage('User dibuat')
  create(@Body() dto: CreateUserDto): Promise<UserView> {
    return this.users.create(dto);
  }

  @RequirePermissions('users.manage')
  @Patch(':id')
  @ResponseMessage('User diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUserDto): Promise<UserView> {
    return this.users.update(id, dto);
  }

  @RequirePermissions('users.manage')
  @Post(':id/reset-password')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Password direset')
  async resetPassword(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ResetPasswordDto): Promise<null> {
    await this.users.resetPassword(id, dto.newPassword);
    return null;
  }
}
