import { Controller, Get, Post, Patch, Delete, Body, Param } from '@nestjs/common';
import { UserRole } from '../auth/types';
import { Roles } from '../auth/decorators/roles.decorator';
import { AiKnowledgeService } from './ai-knowledge.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/types';

@Controller('ai-knowledge')
export class AiKnowledgeController {
  constructor(private svc: AiKnowledgeService) {}

  @Get('documents')
  list(@CurrentUser() u: AuthUser) { return this.svc.list(u.tenantId); }

  @Get('documents/:id')
  get(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.get(u.tenantId, id); }

  @Post('documents')
  create(@CurrentUser() u: AuthUser, @Body() body: { title: string; content: string }) {
    return this.svc.create(u.tenantId, body.title, body.content);
  }

  @Patch('documents/:id')
  update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: { title?: string; content?: string }) {
    return this.svc.update(u.tenantId, id, body);
  }

  @Delete('documents/:id')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.remove(u.tenantId, id); }

  @Post('reindex')
  reindex(@CurrentUser() u: AuthUser) { return this.svc.reindexAll(u.tenantId); }

  @Get('agent-settings')
  getAgentSettings(@CurrentUser() u: AuthUser) { return this.svc.getAgentSettings(u.tenantId); }

  @Patch('agent-settings')
  @Roles(UserRole.ADMIN)
  updateAgentSettings(@CurrentUser() u: AuthUser, @Body() body: {
    ai_agent_custom_prompt?: string | null;
    ai_agent_use_name?: boolean;
    ai_agent_use_billing_status?: boolean;
    ai_agent_use_knowledge_base?: boolean;
    ai_agent_max_replies?: number;
    ai_agent_objectives?: string[];
    ai_agent_business_type?: string | null;
    ai_agent_setup_completed?: boolean;
    ai_agent_capture_fields?: string[];
    agent_followup_enabled?: boolean;
    agent_followup_steps?: { delay_hours: number; template_name: string }[];
  }) {
    return this.svc.updateAgentSettings(u.tenantId, body);
  }
}
