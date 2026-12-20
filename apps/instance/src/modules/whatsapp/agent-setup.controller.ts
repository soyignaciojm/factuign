import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole } from '../auth/types';
import type { AuthUser } from '../auth/types';
import { AgentSetupService } from './agent-setup.service';

/** Agente de puesta en marcha: pregunta cómo es el negocio y configura el agente de WhatsApp. Solo administrador. */
@Controller('agent-setup')
@Roles(UserRole.ADMIN)
export class AgentSetupController {
  constructor(private readonly setup: AgentSetupService) {}

  @Get('status')
  status(@CurrentUser() u: AuthUser) { return this.setup.status(u.tenantId); }

  @Post()
  @Throttle({ short: { limit: 2, ttl: 1000 }, medium: { limit: 20, ttl: 60000 } })
  start(@CurrentUser() u: AuthUser, @Body() body: any) { return this.setup.start(u.tenantId, body ?? {}, u.email ?? u.id ?? 'administrador'); }

  @Post('undo')
  undo(@CurrentUser() u: AuthUser) { return this.setup.undo(u.tenantId); }

  /** Declarada la última: ':id' se quedaría con las demás. */
  @Get(':id')
  poll(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.setup.poll(u.tenantId, id); }
}
