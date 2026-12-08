import { Controller, Get, Put, Body } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { CompanyService } from './company.service';
import { UpdateCompanyDto } from './dto/update-company.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/types';
import { UserRole } from '../auth/types';

/** La ficha de la empresa viaja al navegador sin el permiso de Google Calendar (si está conectado lo dice /google-calendar/status). */
function hideSecrets(row: any) {
  if (!row || typeof row !== 'object') return row;
  const { google_calendar_refresh_token: _token, ...rest } = row;
  return rest;
}

@Controller('company')
export class CompanyController {
  constructor(private svc: CompanyService) {}
  @Get()  get(@CurrentUser() u: AuthUser)                          { return this.svc.get(u.tenantId).then(hideSecrets); }
  @Put() @Roles(UserRole.ADMIN) update(@CurrentUser() u: AuthUser, @Body() dto: UpdateCompanyDto) { return this.svc.update(u.tenantId, dto).then(hideSecrets); }

  /** Perfil del negocio: quién firma, cuándo da videollamada el agente, embudos… */
  @Get('business')
  getBusiness(@CurrentUser() u: AuthUser) { return this.svc.getBusiness(u.tenantId); }

  @Put('business')
  @Roles(UserRole.ADMIN)
  setBusiness(@CurrentUser() u: AuthUser, @Body() body: any) { return this.svc.setBusiness(u.tenantId, body ?? {}); }

  @Get('sequences')
  getSequences(@CurrentUser() u: AuthUser) { return this.svc.getSequences(u.tenantId); }

  @Put('sequences')
  @Roles(UserRole.ADMIN)
  setSequences(@CurrentUser() u: AuthUser, @Body() dto: { invoice_next?: number; quote_next?: number }) {
    return this.svc.setSequences(u.tenantId, dto);
  }
}
