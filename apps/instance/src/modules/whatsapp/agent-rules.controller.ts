import { Body, Controller, Delete, Get, Param, Put } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole } from '../auth/types';
import type { AuthUser } from '../auth/types';
import { listAgentRules, resetAgentRule, saveAgentRule, SERVER_SAFEGUARDS } from './agent-rules';

/** Reglas fijas del agente (Configuración → Agente IA). Verlas y cambiarlas: solo el administrador. */
@Controller('agent-rules')
@Roles(UserRole.ADMIN)
export class AgentRulesController {
  @Get()
  list() { return { rules: listAgentRules(), safeguards: SERVER_SAFEGUARDS }; }

  @Put(':id')
  save(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) {
    saveAgentRule(id, body?.text, (u as any)?.email ?? (u as any)?.id ?? 'administrador');
    return { rules: listAgentRules() };
  }

  @Delete(':id')
  reset(@Param('id') id: string) {
    resetAgentRule(id);
    return { rules: listAgentRules() };
  }
}
