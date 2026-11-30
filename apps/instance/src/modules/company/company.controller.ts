import { Controller, Get, Put, Body } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { CompanyService } from './company.service';
import { UpdateCompanyDto } from './dto/update-company.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/types';
import { UserRole } from '../auth/types';

@Controller('company')
export class CompanyController {
  constructor(private svc: CompanyService) {}
  @Get()  get(@CurrentUser() u: AuthUser)                          { return this.svc.get(u.tenantId); }
  @Put()  update(@CurrentUser() u: AuthUser, @Body() dto: UpdateCompanyDto) { return this.svc.update(u.tenantId, dto); }

  /** Perfil del negocio: quién firma, cuándo da videollamada el agente, embudos… */
  @Get('business')
  getBusiness(@CurrentUser() u: AuthUser) { return this.svc.getBusiness(u.tenantId); }

  @Put('business')
  @Roles(UserRole.ADMIN)
  setBusiness(@CurrentUser() u: AuthUser, @Body() body: any) { return this.svc.setBusiness(u.tenantId, body ?? {}); }

  @Get('sequences')
  getSequences(@CurrentUser() u: AuthUser) { return this.svc.getSequences(u.tenantId); }

  @Put('sequences')
  setSequences(@CurrentUser() u: AuthUser, @Body() dto: { invoice_next?: number; quote_next?: number }) {
    return this.svc.setSequences(u.tenantId, dto);
  }
}
