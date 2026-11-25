import { Controller, Get, Post, Put, Delete, Body, Param, Query } from '@nestjs/common';
import { ProjectsService } from './projects.service';
import { CreateProjectDto, UpdateProjectDto } from './dto/project.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/types';

@Controller('projects')
export class ProjectsController {
  constructor(private svc: ProjectsService) {}
  @Get()      list(@CurrentUser() u: AuthUser, @Query() q: any)                               { return this.svc.list(u.tenantId, q); }
  @Get(':id') get(@CurrentUser() u: AuthUser, @Param('id') id: string)                        { return this.svc.get(u.tenantId, id); }
  @Post()     create(@CurrentUser() u: AuthUser, @Body() dto: CreateProjectDto)                { return this.svc.create(u.tenantId, dto); }
  @Put(':id') update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateProjectDto) { return this.svc.update(u.tenantId, id, dto); }
  @Delete(':id') remove(@CurrentUser() u: AuthUser, @Param('id') id: string)                  { return this.svc.remove(u.tenantId, id); }
}
