import { Controller, Get } from '@nestjs/common';
import { AuthenticatedOnly } from '../../src/core/auth/decorators/authenticated-only.decorator';
import { RequirePermissions } from '../../src/core/auth/decorators/require-permissions.decorator';

/** Controller khusus test untuk menguji perilaku guard RBAC. */
@Controller('probe')
export class RbacProbeController {
  @Get('open')
  open(): string {
    return 'open';
  }

  @AuthenticatedOnly()
  @Get('me')
  me(): string {
    return 'me';
  }

  @RequirePermissions('users.manage')
  @Get('admin')
  admin(): string {
    return 'admin';
  }
}
