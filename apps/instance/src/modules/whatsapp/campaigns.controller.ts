import { Controller, Get, Post, Put, Delete, Body, Param, Query, Req, HttpCode, VERSION_NEUTRAL, BadRequestException } from '@nestjs/common';
import type { Request } from 'express';
import { CampaignsService } from './campaigns.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { UserRole } from '../auth/types';
import type { AuthUser } from '../auth/types';

@Controller('campaigns')
export class CampaignsController {
  constructor(private readonly svc: CampaignsService) {}

  @Get() list(@CurrentUser() u: AuthUser) { return this.svc.list(u.tenantId); }
  @Post() @Roles(UserRole.ADMIN) create(@CurrentUser() u: AuthUser, @Body() dto: any) { return this.svc.create(u.tenantId, dto ?? {}); }
  @Put(':id') @Roles(UserRole.ADMIN) update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: any) { return this.svc.update(u.tenantId, id, dto ?? {}); }
  @Delete(':id') @Roles(UserRole.ADMIN) remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.remove(u.tenantId, id); }

  @Get(':id/contacts') contacts(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.contacts(u.tenantId, id); }
  @Post(':id/contacts') @Roles(UserRole.ADMIN) add(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: any) { return this.svc.enrollManual(u.tenantId, id, dto ?? {}); }
  @Put('contacts/:contactId/stop') @Roles(UserRole.ADMIN) stop(@CurrentUser() u: AuthUser, @Param('contactId') cid: string) { return this.svc.stopContact(u.tenantId, cid); }

  /** Sube el archivo de un paso. El cuerpo es el archivo tal cual (no un formulario); nombre y tipo van en la dirección. */
  @Post('media') @Roles(UserRole.ADMIN)
  async media(@CurrentUser() u: AuthUser, @Req() req: Request, @Query('name') name = 'archivo', @Query('type') type = '') {
    const chunks: Buffer[] = []; let size = 0;
    for await (const c of req as any) { size += c.length; if (size > 17 * 1024 * 1024) throw new BadRequestException('El archivo pesa más de 16 MB.'); chunks.push(c); }
    return this.svc.uploadMedia(u.tenantId, String(name).slice(0, 120), String(type || req.headers['content-type'] || ''), Buffer.concat(chunks));
  }
}

/** Dirección pública a la que Systeme.io (u otro formulario) avisa cuando alguien se apunta a una campaña. */
@Controller({ path: 'webhooks/campaign', version: VERSION_NEUTRAL })
export class CampaignsHookController {
  constructor(private readonly svc: CampaignsService) {}
  @Public() @Post(':key') @HttpCode(200)
  hook(@Param('key') key: string, @Body() body: any) {
    if (!/^[a-f0-9]{20,64}$/.test(key)) return { ok: false };
    return this.svc.enrollByHook(key, body ?? {});
  }
  @Public() @Post(':key/stop') @HttpCode(200)
  stop(@Param('key') key: string, @Body() body: any) {
    if (!/^[a-f0-9]{20,64}$/.test(key)) return { ok: false };
    return this.svc.stopByHook(key, body ?? {});
  }
}
