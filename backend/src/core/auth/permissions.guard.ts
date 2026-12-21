import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AUTHENTICATED_ONLY_KEY } from './decorators/authenticated-only.decorator';
import { IS_PUBLIC_KEY } from './decorators/public.decorator';
import { REQUIRED_PERMISSIONS_KEY } from './decorators/require-permissions.decorator';
import { permissionsOf, type Permission } from './permissions';
import type { AuthUser } from './types/auth-user';

const ACCESS_DENIED = 'Akses ditolak';

/** Default deny: route ber-JWT wajib menyatakan @RequirePermissions atau @AuthenticatedOnly. */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, targets)) return true;

    const user = context.switchToHttp().getRequest<Request & { user?: AuthUser }>().user;
    if (!user) throw new ForbiddenException(ACCESS_DENIED);

    const required = this.reflector.getAllAndOverride<Permission[] | undefined>(REQUIRED_PERMISSIONS_KEY, targets);
    if (required && required.length > 0) {
      const owned = permissionsOf(user.roles);
      if (required.every((permission) => owned.has(permission))) return true;
      throw new ForbiddenException(ACCESS_DENIED);
    }
    if (this.reflector.getAllAndOverride<boolean | undefined>(AUTHENTICATED_ONLY_KEY, targets)) return true;
    throw new ForbiddenException(ACCESS_DENIED);
  }
}
