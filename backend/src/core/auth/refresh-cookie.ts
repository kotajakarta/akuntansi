import type { CookieOptions, Request, Response } from 'express';
import type { AppConfig } from '../config/app-config';

export const REFRESH_COOKIE = 'rt';
const COOKIE_PATH = '/api/v1/auth';
const DAY_MS = 24 * 60 * 60 * 1000;

function baseOptions(config: AppConfig): CookieOptions {
  return { httpOnly: true, secure: config.get('COOKIE_SECURE'), sameSite: 'strict', path: COOKIE_PATH };
}

export function setRefreshCookie(res: Response, token: string, config: AppConfig): void {
  res.cookie(REFRESH_COOKIE, token, { ...baseOptions(config), maxAge: config.get('REFRESH_TOKEN_TTL_DAYS') * DAY_MS });
}

export function clearRefreshCookie(res: Response, config: AppConfig): void {
  res.clearCookie(REFRESH_COOKIE, baseOptions(config));
}

export function readRefreshCookie(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[REFRESH_COOKIE];
  return typeof value === 'string' && value.length > 0 && value.length <= 200 ? value : undefined;
}
