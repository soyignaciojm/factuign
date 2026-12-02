import { Injectable, Inject, Logger, forwardRef } from '@nestjs/common';
import { LicenseService } from '../license/license.service';
import { Cron } from '@nestjs/schedule';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { YCloudProviderService } from '../whatsapp/ycloud-provider.service';
import { FOLLOWUP_TEMPLATES, templateComponents } from './followup-templates.util';

/**
 * Seguimiento automático de leads: programa envíos de plantillas de WhatsApp escalonados
 * y los cancela si el cliente responde. Reutiliza el patrón claim-then-process del drain
 * de automatizaciones. Requiere plantillas aprobadas en YCloud.
 */
@Injectable()
export class AgentFollowupsService {
  private readonly logger = new Logger(AgentFollowupsService.name);

  constructor(
    @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient,
    @Inject(forwardRef(() => YCloudProviderService)) private readonly ycloud: YCloudProviderService,
  ) {}

  /** Crea las plantillas seed en YCloud (requieren aprobación posterior de WhatsApp). */
  async createSeedTemplates(): Promise<{ created: string[]; errors: Record<string, string> }> {
    const created: string[] = [];
    const errors: Record<string, string> = {};
    for (const def of FOLLOWUP_TEMPLATES) {
      try {
        await this.ycloud.createTemplate({
          name: def.name, category: def.category, language: def.language,
          components: templateComponents(def),
        });
        created.push(def.name);
      } catch (err: any) {
        errors[def.name] = err.response?.data?.error?.message ?? err.message;
      }
    }
    return { created, errors };
  }

  /** Estado de aprobación de las plantillas seed en YCloud. */
  async templatesStatus(): Promise<{ name: string; label: string; status: string }[]> {
    let items: any[] = [];
    try { items = await this.ycloud.listTemplates(); } catch { /* sin YCloud */ }
    return FOLLOWUP_TEMPLATES.map(def => {
      const t = (items as any[]).find(x => x.name === def.name);
      return { name: def.name, label: def.label, status: t?.status ?? 'NOT_CREATED' };
    });
  }

  /** Programa la secuencia de seguimiento para un lead recién captado (según config del tenant). */
  async scheduleFor(tenantId: string, clientId: string, conversationId: string): Promise<void> {
    const { data: tenant } = await this.sb.from('tenants')
      .select('agent_followup_enabled, agent_followup_steps').eq('id', tenantId).single();
    if (!tenant || !(tenant as any).agent_followup_enabled) return;
    const steps: { delay_hours: number; template_name: string }[] = (tenant as any).agent_followup_steps ?? [];
    if (!steps.length) return;

    // Evita duplicar secuencia si ya hay tareas pendientes para este cliente.
    const { count } = await this.sb.from('agent_followup_tasks')
      .select('id', { count: 'exact', head: true })
      .eq('client_id', clientId).eq('status', 'pending');
    if ((count ?? 0) > 0) return;

    const now = Date.now();
    const rows = steps.map((s, i) => ({
      tenant_id: tenantId, client_id: clientId, conversation_id: conversationId,
      step_index: i, template_name: s.template_name,
      run_at: new Date(now + (s.delay_hours ?? 24) * 3_600_000).toISOString(),
      status: 'pending',
    }));
    await this.sb.from('agent_followup_tasks').insert(rows);
  }

  /** Cancela los seguimientos pendientes de un cliente (respondió / reservó / se convirtió). */
  async cancelFor(clientId: string): Promise<void> {
    await this.sb.from('agent_followup_tasks')
      .update({ status: 'cancelled' }).eq('client_id', clientId).eq('status', 'pending');
  }

  /** Drain cada minuto: envía las plantillas de seguimiento vencidas (claim-then-process). */
  @Cron('0 * * * * *')
  async drain(): Promise<void> {
    if (LicenseService.blocked()) return;
    const { data: due } = await this.sb.from('agent_followup_tasks')
      .select('id, tenant_id, client_id, template_name')
      .eq('status', 'pending').lte('run_at', new Date().toISOString())
      .order('run_at', { ascending: true }).limit(50);
    if (!due?.length) return;

    for (const task of due) {
      const { data: claimed } = await this.sb.from('agent_followup_tasks')
        .update({ status: 'running' }).eq('id', task.id).eq('status', 'pending').select('id').maybeSingle();
      if (!claimed) continue;
      try {
        const { data: client } = await this.sb.from('clients')
          .select('name, phone_whatsapp').eq('id', task.client_id).single();
        if (!client?.phone_whatsapp) { await this.mark(task.id, 'failed'); continue; }
        const firstName = (client.name ?? '').split(' ')[0] || 'Hola';
        await this.ycloud.sendTemplate(client.phone_whatsapp, task.template_name, [firstName]);
        await this.mark(task.id, 'sent');
      } catch (err: any) {
        this.logger.error(`followup ${task.id} (${task.template_name}): ${err.response?.data?.error?.message ?? err.message}`);
        await this.mark(task.id, 'failed');
      }
    }
  }

  private async mark(id: string, status: string) {
    await this.sb.from('agent_followup_tasks').update({ status }).eq('id', id);
  }
}
