import { SetMetadata } from '@nestjs/common';

export const AUTHENTICATED_ONLY_KEY = 'auth:authenticatedOnly';

/** Cukup login, tanpa permission khusus (mis. /auth/me). Harus ditulis eksplisit (default deny). */
export const AuthenticatedOnly = (): MethodDecorator & ClassDecorator => SetMetadata(AUTHENTICATED_ONLY_KEY, true);
