import { Controller, Get, Post, Put, Delete, Body, Param, Query } from '@nestjs/common';
import { UserRole } from '../auth/types';
import { Roles } from '../auth/decorators/roles.decorator';
import { ClientsService } from './clients.service';
import { ClientSummaryService } from './client-summary.service';
import { CreateClientDto, UpdateClientDto } from './dto/client.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/types';

@Controller('clients')
export class ClientsController {
  constructor(private svc: ClientsService, private summarySvc: ClientSummaryService) {}
  @Get()                list(@CurrentUser() u: AuthUser, @Query() q: any)                           { return this.svc.list(u.tenantId, q); }
  @Get('no-contact')    noContact(@CurrentUser() u: AuthUser)                                        { return this.summarySvc.noContactClients(u.tenantId); }
  @Get(':id/summary')   summary(@CurrentUser() u: AuthUser, @Param('id') id: string)                { return this.summarySvc.summary(u.tenantId, id); }
  @Put(':id/status')    status(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.summarySvc.setStatus(u.tenantId, id, body ?? {}); }
  @Get(':id')           get(@CurrentUser() u: AuthUser, @Param('id') id: string)                    { return this.svc.get(u.tenantId, id); }
  @Post()               create(@CurrentUser() u: AuthUser, @Body() dto: CreateClientDto)             { return this.svc.create(u.tenantId, dto); }
  @Put(':id')           update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateClientDto) { return this.svc.update(u.tenantId, id, dto); }
  @Delete(':id') @Roles(UserRole.ADMIN) remove(@CurrentUser() u: AuthUser, @Param('id') id: string)                 { return this.svc.remove(u.tenantId, id); }
}
