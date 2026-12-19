import { Body, Controller, Delete, Get, Param, Put } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole } from '../auth/types';
import type { AuthUser } from '../auth/types';
import { listAgentRules, resetAgentRule, saveAgentRule, SERVER_SAFEGUARDS } from './agent-rules';
import { KNOW, listCallCases, MAX_CASES, MAX_QUESTIONS, saveCallCases } from './agent-call-cases';
import { listProducts, saveProducts, PRODUCT_KINDS, MAX_PRODUCTS } from './agent-products';

/** Reglas fijas del agente (Configuración → Agente IA). Verlas y cambiarlas: solo el administrador. */
@Controller('agent-rules')
@Roles(UserRole.ADMIN)
export class AgentRulesController {
  @Get()
  list() { return { rules: listAgentRules(), safeguards: SERVER_SAFEGUARDS }; }

  /** Casos en los que el agente puede dar videollamada. Declaradas antes de ':id'. */
  @Get('call-cases')
  callCases() { return { cases: listCallCases(), know: KNOW.map(k => ({ key: k.key, title: k.title })), max_cases: MAX_CASES, max_questions: MAX_QUESTIONS }; }

  @Put('call-cases')
  saveCases(@Body() body: any) { return { cases: saveCallCases(body?.cases) }; }

  /** Lo que ofrece el negocio y para quién (el agente decide con esto qué encaja). Declaradas antes de ':id'. */
  @Get('products')
  products() { return { products: listProducts(), kinds: PRODUCT_KINDS, max: MAX_PRODUCTS }; }

  @Put('products')
  saveProductList(@Body() body: any) { return { products: saveProducts(body?.products) }; }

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
