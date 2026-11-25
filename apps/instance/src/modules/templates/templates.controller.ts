import { Controller, Get, Post, Put, Delete, Body, Param, Query, HttpCode } from '@nestjs/common';
import { TemplatesService } from './templates.service';
import { CreateTemplateDto, UpdateTemplateDto } from './dto/template.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/types';

@Controller('templates')
export class TemplatesController {
  constructor(private svc: TemplatesService) {}
  @Get()              list(@CurrentUser() u: AuthUser, @Query() q: any)                                    { return this.svc.list(u.tenantId, q); }
  @Get('variables')   variables()                                                                           { return this.svc.getDefaultVariables(); }
  @Get('ycloud')      ycloud()                                                                              { return this.svc.listYCloud(); }
  @Get(':id')         get(@CurrentUser() u: AuthUser, @Param('id') id: string)                             { return this.svc.get(u.tenantId, id); }
  @Post()             create(@CurrentUser() u: AuthUser, @Body() dto: CreateTemplateDto)                   { return this.svc.create(u.tenantId, u.id, dto); }
  @Put(':id')         update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateTemplateDto) { return this.svc.update(u.tenantId, id, dto); }
  @Delete(':id') @HttpCode(204) remove(@CurrentUser() u: AuthUser, @Param('id') id: string)               { return this.svc.remove(u.tenantId, id); }
}
