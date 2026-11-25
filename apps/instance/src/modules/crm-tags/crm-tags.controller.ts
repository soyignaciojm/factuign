import { Controller, Get, Post, Put, Delete, Body, Param } from '@nestjs/common';
import { CrmTagsService } from './crm-tags.service';
import { CreateTagDto, SetClientTagsDto } from './dto/tag.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/types';

@Controller('crm-tags')
export class CrmTagsController {
  constructor(private svc: CrmTagsService) {}

  @Get()
  list(@CurrentUser() u: AuthUser) { return this.svc.list(u.tenantId); }

  @Post()
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateTagDto) { return this.svc.create(u.tenantId, dto); }

  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.remove(u.tenantId, id); }

  @Get('clients/:clientId')
  getClientTags(@Param('clientId') clientId: string) { return this.svc.getClientTags(clientId); }

  @Put('clients/:clientId')
  setClientTags(@CurrentUser() u: AuthUser, @Param('clientId') clientId: string, @Body() dto: SetClientTagsDto) {
    return this.svc.setClientTags(u.tenantId, clientId, dto.tag_ids);
  }
}
