import { Controller, Get, Post, Delete, Body, Param } from '@nestjs/common';
import { ApiKeysService } from './api-keys.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/types';
import type { AuthUser } from '../auth/types';

@Controller('admin/api-keys')
@Roles(UserRole.ADMIN)
export class ApiKeysController {
  constructor(private svc: ApiKeysService) {}

  @Get()
  list(@CurrentUser() u: AuthUser) { return this.svc.list(u.tenantId); }

  @Post()
  create(@CurrentUser() u: AuthUser, @Body() body: { name: string; scopes: string[] }) {
    return this.svc.create(u.tenantId, body.name, body.scopes ?? []);
  }

  @Delete(':id')
  revoke(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.revoke(u.tenantId, id); }
}
