import { Controller, Get, Post, Put, Delete, Body, Param, Query } from '@nestjs/common';
import { ProspectingService } from './prospecting.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/types';
import type { AuthUser } from '../auth/types';

/** Prospección de negocios. Todo, también la lectura, es solo del administrador. */
@Controller('prospecting')
@Roles(UserRole.ADMIN)
export class ProspectingController {
  constructor(private readonly svc: ProspectingService) {}

  /** La pantalla la usa para saber si enseña el menú: a quien no es administrador le responde 403. */
  @Get('access')
  access() { return this.svc.access(); }

  @Post('apify-token')
  saveToken(@Body() body: any) { return this.svc.saveToken(body?.token); }

  @Get('campaigns')
  campaigns(@CurrentUser() u: AuthUser) { return this.svc.listCampaigns(u.tenantId); }

  @Post('campaigns')
  create(@CurrentUser() u: AuthUser, @Body() body: any) { return this.svc.createCampaign(u.tenantId, body ?? {}); }

  @Post('campaigns/:id/run')
  run(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.startRun(u.tenantId, id); }

  @Delete('campaigns/:id')
  removeCampaign(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.deleteCampaign(u.tenantId, id); }

  @Get('leads')
  leads(@CurrentUser() u: AuthUser, @Query('campaign_id') campaign_id?: string, @Query('stage') stage?: string, @Query('search') search?: string) {
    return this.svc.listLeads(u.tenantId, { campaign_id, stage, search });
  }

  @Get('route')
  route(@CurrentUser() u: AuthUser, @Query('campaign_id') campaign_id?: string) { return this.svc.route(u.tenantId, campaign_id); }

  @Put('leads/:id')
  update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.svc.updateLead(u.tenantId, id, body ?? {}, u.email ?? ''); }

  @Post('leads/:id/appointment')
  appointment(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.svc.setAppointment(u.tenantId, id, body ?? {}, u.email ?? ''); }

  @Delete('leads/:id')
  removeLead(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.deleteLead(u.tenantId, id); }
}
