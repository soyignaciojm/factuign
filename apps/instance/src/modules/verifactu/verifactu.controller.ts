import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { VerifactuService } from './verifactu.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole, type AuthUser } from '../auth/types';
import { declaracionResponsable } from './sistema';

/** Veri*factu: quien lleva la facturación lo consulta y corrige; activarlo y el certificado, solo el administrador. */
@Controller('verifactu')
@Roles(UserRole.ADMIN, UserRole.USER)
export class VerifactuController {
  constructor(private svc: VerifactuService) {}

  /** Declaración responsable del programa: tiene que poder consultarse desde el propio programa. */
  @Get('declaration') declaration() { return declaracionResponsable(); }
  @Get('status') status(@CurrentUser() u: AuthUser) { return this.svc.status(u.tenantId); }
  @Put('settings') @Roles(UserRole.ADMIN) configure(@CurrentUser() u: AuthUser, @Body() dto: any) { return this.svc.configure(u.tenantId, dto ?? {}); }
  @Post('certificate') @HttpCode(200) @Roles(UserRole.ADMIN) upload(@CurrentUser() u: AuthUser, @Body() dto: any) { return this.svc.uploadCertificate(u.tenantId, dto ?? {}); }
  @Delete('certificate') @Roles(UserRole.ADMIN) removeCert(@CurrentUser() u: AuthUser) { return this.svc.deleteCertificate(u.tenantId); }
  @Get('records') list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.svc.list(u.tenantId, q ?? {}); }
  @Get('records/:id') get(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.get(u.tenantId, id); }
  @Post('records/:id/resubmit') @HttpCode(200) resubmit(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.resubmit(u.tenantId, id); }
  @Post('send') @HttpCode(200) @Roles(UserRole.ADMIN) send(@CurrentUser() u: AuthUser) { return this.svc.sendNow(u.tenantId); }
}
