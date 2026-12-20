import { Body, Controller, Delete, Get, Inject, Param, Put } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { loadBusiness, saveBusinessPatch } from '../../common/business-profile';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole } from '../auth/types';
import type { AuthUser } from '../auth/types';
import { listAgentRules, SERVER_SAFEGUARDS, withRule, withoutRule } from './agent-rules';
import { checkProducts, MAX_PRODUCTS, PRODUCT_KINDS } from './agent-products';

/**
 * Reglas del agente y lo que ofrece el negocio (Configuración → Agente IA). Verlas y cambiarlas: solo el administrador.
 * Se guardan en el perfil del negocio. Los casos de cita se editan en «Negocio y agente».
 */
@Controller('agent-rules')
@Roles(UserRole.ADMIN)
export class AgentRulesController {
  constructor(@Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient) {}

  @Get()
  async list(@CurrentUser() u: AuthUser) { return { rules: listAgentRules(await loadBusiness(this.sb, u.tenantId)), safeguards: SERVER_SAFEGUARDS }; }

  /** Lo que ofrece el negocio y para quién (el agente decide con esto qué encaja). Declaradas antes de ':id'. */
  @Get('products')
  async products(@CurrentUser() u: AuthUser) { return { products: (await loadBusiness(this.sb, u.tenantId)).products, kinds: PRODUCT_KINDS, max: MAX_PRODUCTS }; }

  @Put('products')
  async saveProducts(@CurrentUser() u: AuthUser, @Body() body: any) {
    return { products: (await saveBusinessPatch(this.sb, u.tenantId, { products: checkProducts(body?.products) })).products };
  }

  @Put(':id')
  async save(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) {
    const rules = withRule(await loadBusiness(this.sb, u.tenantId), id, body?.text, u.email ?? u.id ?? 'administrador');
    await saveBusinessPatch(this.sb, u.tenantId, { rules });
    return this.list(u);
  }

  @Delete(':id')
  async reset(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const rules = withoutRule(await loadBusiness(this.sb, u.tenantId), id);
    await saveBusinessPatch(this.sb, u.tenantId, { rules });
    return this.list(u);
  }
}
