import { Controller, Get, Post, Put, Delete, Body, Param, Query } from '@nestjs/common';
import { ClientsService } from './clients.service';
import { CreateClientDto, UpdateClientDto } from './dto/client.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/types';

@Controller('clients')
export class ClientsController {
  constructor(private svc: ClientsService) {}
  @Get()                list(@CurrentUser() u: AuthUser, @Query() q: any)                           { return this.svc.list(u.tenantId, q); }
  @Get(':id')           get(@CurrentUser() u: AuthUser, @Param('id') id: string)                    { return this.svc.get(u.tenantId, id); }
  @Post()               create(@CurrentUser() u: AuthUser, @Body() dto: CreateClientDto)             { return this.svc.create(u.tenantId, dto); }
  @Put(':id')           update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateClientDto) { return this.svc.update(u.tenantId, id, dto); }
  @Delete(':id')        remove(@CurrentUser() u: AuthUser, @Param('id') id: string)                 { return this.svc.remove(u.tenantId, id); }
}
