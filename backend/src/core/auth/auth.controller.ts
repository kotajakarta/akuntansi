import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { ResponseMessage } from '../../common/http/response-message.decorator';
import { AppConfig } from '../config/app-config';
import { AuthService } from './auth.service';
import { AuthenticatedOnly } from './decorators/authenticated-only.decorator';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import { LoginDto } from './dto/login.dto';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './refresh-cookie';
import type { AuthUser, ClientMeta, LoginResult } from './types/auth-user';

/** Anti brute force: 5 percobaan per menit per IP. */
const AUTH_THROTTLE = { limit: 5, ttl: 60_000 };

export type SessionView = Omit<LoginResult, 'refreshToken'>;

function clientMeta(req: Request): ClientMeta {
  const userAgent = req.get('user-agent');
  return { ip: req.ip ?? null, userAgent: userAgent ? userAgent.slice(0, 255) : null };
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: AppConfig,
  ) {}

  @Public()
  @Throttle({ default: AUTH_THROTTLE })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Login berhasil')
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<SessionView> {
    const result = await this.auth.login(dto.username, dto.password, clientMeta(req));
    return this.respondWithSession(result, res);
  }

  @Public()
  @Throttle({ default: AUTH_THROTTLE })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<SessionView> {
    const result = await this.auth.refresh(readRefreshCookie(req), clientMeta(req));
    return this.respondWithSession(result, res);
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Logout berhasil')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<null> {
    await this.auth.logout(readRefreshCookie(req));
    clearRefreshCookie(res, this.config);
    return null;
  }

  @ApiBearerAuth()
  @AuthenticatedOnly()
  @Get('me')
  me(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }

  private respondWithSession(result: LoginResult, res: Response): SessionView {
    const { refreshToken, ...session } = result;
    setRefreshCookie(res, refreshToken, this.config);
    return session;
  }
}
