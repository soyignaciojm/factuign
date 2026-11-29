import { Module } from '@nestjs/common';
import { Controller, Get, Post, Put, Body, Param } from '@nestjs/common';
import { EmailInboxService } from './email-inbox.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';
import { AdminConfigModule } from '../admin-config/admin-config.module';
import { AdminConfigService } from '../admin-config/admin-config.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/types';
import type { AuthUser } from '../auth/types';

@Controller('email-inbox')
export class EmailInboxController {
  constructor(private readonly svc: EmailInboxService, private readonly admin: AdminConfigService) {}

  @Get('status') status() { return this.svc.status(); }

  /** Guarda los datos del buzón. La contraseña solo se cambia si se escribe una nueva. */
  @Put('config') @Roles(UserRole.ADMIN)
  async save(@Body() body: any) {
    const vars: Record<string, string> = {};
    if (typeof body?.host === 'string') vars.IMAP_HOST = body.host.trim();
    if (body?.port) vars.IMAP_PORT = String(Number(body.port) || 993);
    if (typeof body?.user === 'string') vars.IMAP_USER = body.user.trim();
    if (body?.pass) vars.IMAP_PASS = String(body.pass);
    if (typeof body?.enabled === 'boolean') vars.IMAP_SYNC = body.enabled ? 'on' : 'off';
    await this.admin.updateEnvVars(vars);
    return this.svc.status();
  }

  @Post('test') @Roles(UserRole.ADMIN)
  test(@Body() body: any) { return this.svc.test(body ?? {}); }

  @Post('sync')
  sync(@Body() body: any) { return this.svc.sync(typeof body?.client_id === 'string' ? body.client_id : undefined); }

  @Get('client/:id')
  forClient(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.forClient(u.tenantId, id); }
}

@Module({
  imports: [AdminConfigModule],
  controllers: [EmailInboxController],
  providers: [EmailInboxService, SupabaseAdminProvider],
  exports: [EmailInboxService],
})
export class EmailInboxModule {}
