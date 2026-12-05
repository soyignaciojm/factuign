import { Controller, Get } from '@nestjs/common';
import { VerifactuService } from './verifactu.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole, type AuthUser } from '../auth/types';

@Controller('verifactu')
export class VerifactuController {
  constructor(private svc: VerifactuService) {}

  /** Estado de Veri*factu y comprobación de la cadena de registros. */
  @Get('status') @Roles(UserRole.ADMIN, UserRole.USER)
  status(@CurrentUser() u: AuthUser) { return this.svc.status(u.tenantId); }
}
