import { Controller, Get, Post } from '@nestjs/common';
import { AgentFollowupsService } from './agent-followups.service';

@Controller('agent-followups')
export class AgentFollowupsController {
  constructor(private readonly svc: AgentFollowupsService) {}

  /** Crea las plantillas seed de seguimiento en YCloud (requieren aprobación de WhatsApp). */
  @Post('seed-templates')
  seedTemplates() { return this.svc.createSeedTemplates(); }

  /** Estado de aprobación de las plantillas seed. */
  @Get('templates-status')
  templatesStatus() { return this.svc.templatesStatus(); }
}
