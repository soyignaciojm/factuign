import { Controller, Get, Post, Put, Delete, Body, Param, Query } from '@nestjs/common';
import { ProjectsService } from './projects.service';
import { CreateProjectDto, UpdateProjectDto } from './dto/project.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/types';

@Controller('projects')
export class ProjectsController {
  constructor(private svc: ProjectsService) {}
  @Get()      list(@CurrentUser() u: AuthUser, @Query() q: any)                               { return this.svc.list(u.tenantId, q); }
  // Antes de ':id' para que «client-trainings» no se tome por un id.
  @Get('client-trainings/:clientId') clientTrainings(@CurrentUser() u: AuthUser, @Param('clientId') clientId: string) { return this.svc.clientTrainings(u.tenantId, clientId); }
  @Get('trainings-overview') overview(@CurrentUser() u: AuthUser) { return this.svc.trainingsOverview(u.tenantId); }
  @Get('systeme-courses')    courses() { return this.svc.systemeCourses(); }
  @Get(':id/students')    students(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.students(u.tenantId, id); }
  @Post(':id/students')   addStudent(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: { client_id?: string }) { return this.svc.addStudent(u.tenantId, id, String(body?.client_id ?? '')); }
  @Delete(':id/students/:clientId') removeStudent(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('clientId') clientId: string) { return this.svc.removeStudent(u.tenantId, id, clientId); }
  @Get(':id') get(@CurrentUser() u: AuthUser, @Param('id') id: string)                        { return this.svc.get(u.tenantId, id); }
  @Post()     create(@CurrentUser() u: AuthUser, @Body() dto: CreateProjectDto)                { return this.svc.create(u.tenantId, dto); }
  @Put(':id') update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateProjectDto) { return this.svc.update(u.tenantId, id, dto); }
  @Delete(':id') remove(@CurrentUser() u: AuthUser, @Param('id') id: string)                  { return this.svc.remove(u.tenantId, id); }
}
