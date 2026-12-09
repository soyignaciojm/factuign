import { Controller, Get, Global, Inject, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit, Param, Query } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN, SupabaseAdminProvider } from '../../config/supabase.provider';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole } from '../auth/types';
import type { AuthUser } from '../auth/types';
import { aiCost, audioCost, byChannel, roughTokens, summarize, whatsappCharge, type CostRow } from './costs.util';
import { setCostSink, type AiCostEvent } from './track';
import { YCloudProviderService } from '../whatsapp/ycloud-provider.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COLS = 'created_at, source, kind, model, conversation_id, client_id, tokens_in, tokens_cached, tokens_out, amount, currency, estimated';
export const COSTS_MISSING = 'El control de costes todavía no guarda nada: falta ejecutar en Supabase la migración 039_usage_costs.sql.';

/**
 * Control de costes: apunta lo que cuesta cada consulta a la IA (precio calculado con los tokens que devuelve
 * OpenAI) y cada plantilla de WhatsApp (precio real que comunica YCloud al entregarla). Solo lo ve el administrador.
 */
@Injectable()
export class CostsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CostsService.name);
  private ready: boolean | null = null;
  private readyAt = 0;
  private tenant: string | null = null;

  constructor(@Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient, private readonly moduleRef?: ModuleRef) {}

  onModuleInit() { setCostSink(e => { void this.recordAi(e); }); }
  onModuleDestroy() { setCostSink(null); }

  async isReady(): Promise<boolean> {
    if (this.ready) return true;
    if (Date.now() - this.readyAt < 60000) return false;
    this.readyAt = Date.now();
    const { error } = await this.sb.from('usage_costs').select('id').limit(1);
    this.ready = !error;
    return this.ready;
  }

  /** Una instalación = un negocio. */
  private async tenantId(): Promise<string | null> {
    if (this.tenant) return this.tenant;
    const { data } = await this.sb.from('tenants').select('id').limit(1).maybeSingle();
    this.tenant = (data as any)?.id ?? null;
    return this.tenant;
  }

  async recordAi(e: AiCostEvent): Promise<void> {
    try {
      if (!(await this.isReady())) return;
      const tenant = e.tenantId || await this.tenantId();
      if (!tenant) return;
      const audio = typeof e.seconds === 'number';
      const c = audio
        ? { tokens_in: 0, tokens_cached: 0, tokens_out: 0, amount: audioCost(e.seconds as number), estimated: false }
        : aiCost(e.model, e.usage ?? (e.chars ? { prompt_tokens: roughTokens(e.chars) } : null));
      const { error } = await this.sb.from('usage_costs').insert({
        tenant_id: tenant, source: 'ai', kind: String(e.kind).slice(0, 40), model: String(e.model ?? '').slice(0, 80),
        conversation_id: e.conversationId && UUID.test(e.conversationId) ? e.conversationId : null,
        client_id: e.clientId && UUID.test(e.clientId) ? e.clientId : null,
        ...c, estimated: c.estimated || (!audio && !e.usage), currency: 'USD',
      });
      if (error) this.logger.warn(`coste de IA no apuntado: ${error.message}`);
    } catch (err: any) { this.logger.warn(`coste de IA no apuntado: ${err?.message ?? err}`); }
  }

  /**
   * Aviso de estado de YCloud: cuando un mensaje de pago se entrega, `totalPrice` y `currency` son el cargo real.
   * Se guarda una vez por mensaje (`ref` = su identificador); si llega otro aviso del mismo, se actualiza.
   */
  async recordWhatsapp(wam: any): Promise<void> {
    try {
      const id = String(wam?.id ?? wam?.messageId ?? '');
      const charge = whatsappCharge(wam);
      if (!id || charge.action === 'skip' || !(await this.isReady())) return;
      if (charge.action === 'delete') { await this.sb.from('usage_costs').delete().eq('ref', `wa:${id}`.slice(0, 200)); return; }
      let conv: any = null;
      const { data: msg } = await this.sb.from('whatsapp_messages').select('conversation_id, tenant_id').eq('ycloud_message_id', id).limit(1).maybeSingle();
      if ((msg as any)?.conversation_id) {
        conv = (await this.sb.from('whatsapp_conversations').select('id, client_id, tenant_id').eq('id', (msg as any).conversation_id).maybeSingle()).data;
      } else {
        const digits = String(wam?.to ?? '').replace(/\D/g, '');
        if (digits.length >= 9) conv = (await this.sb.from('whatsapp_conversations').select('id, client_id, tenant_id').in('phone', [digits, `+${digits}`]).limit(1).maybeSingle()).data;
      }
      const tenant = conv?.tenant_id ?? (msg as any)?.tenant_id ?? await this.tenantId();
      if (!tenant) return;
      const { error } = await this.sb.from('usage_costs').upsert({
        tenant_id: tenant, source: 'whatsapp',
        kind: charge.kind,
        model: String(wam?.template?.name ?? '').slice(0, 80) || null,
        conversation_id: conv?.id ?? null, client_id: conv?.client_id ?? null,
        amount: charge.amount, currency: charge.currency, estimated: false, ref: `wa:${id}`.slice(0, 200),
      }, { onConflict: 'ref' });
      if (error) this.logger.warn(`coste de plantilla no apuntado: ${error.message}`);
    } catch (err: any) { this.logger.warn(`coste de plantilla no apuntado: ${err?.message ?? err}`); }
  }

  private async rows(tenantId: string, filter: (q: any) => any): Promise<CostRow[]> {
    const out: CostRow[] = [];
    for (let from = 0; from < 50000; from += 1000) {
      const { data, error } = await filter(this.sb.from('usage_costs').select(COLS).eq('tenant_id', tenantId)).order('created_at', { ascending: true }).range(from, from + 999);
      if (error) throw new Error(error.message);
      out.push(...((data ?? []) as CostRow[]));
      if ((data ?? []).length < 1000) break;
    }
    return out;
  }

  private day(v: unknown, fallback: Date): Date {
    const s = String(v ?? '');
    const d = /^\d{4}-\d{2}-\d{2}/.test(s) ? new Date(s.length === 10 ? `${s}T00:00:00Z` : s) : fallback;
    return Number.isNaN(d.getTime()) ? fallback : d;
  }

  async summary(tenantId: string, fromQ?: string, toQ?: string) {
    if (!(await this.isReady())) return { ready: false, message: COSTS_MISSING };
    const now = new Date();
    const from = this.day(fromQ, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
    const to = this.day(toQ, now);
    // El día «hasta» entra entero; un día de margen a cada lado cubre la diferencia horaria con Madrid.
    const start = new Date(from.getTime() - 2 * 3600000).toISOString();
    const end = new Date(to.getTime() + 26 * 3600000).toISOString();
    const rows = await this.rows(tenantId, q => q.gte('created_at', start).lt('created_at', end));
    const s = summarize(rows);
    // Nombre de cada persona: el del cliente o el que dio en la conversación.
    const convIds = [...new Set(rows.map(r => r.conversation_id).filter(Boolean) as string[])].slice(0, 2000);
    const convs = new Map<string, any>();
    for (let i = 0; i < convIds.length; i += 100) {
      const { data } = await this.sb.from('whatsapp_conversations').select('id, phone, client_id, contact_data').in('id', convIds.slice(i, i + 100));
      for (const c of (data ?? []) as any[]) convs.set(c.id, c);
    }
    const clientIds = [...new Set([...s.people.map(p => p.client_id), ...[...convs.values()].map(c => c.client_id)].filter(Boolean))].slice(0, 300);
    const clients = new Map<string, string>();
    for (let i = 0; i < clientIds.length; i += 100) {
      const { data } = await this.sb.from('clients').select('id, name').in('id', clientIds.slice(i, i + 100));
      for (const c of (data ?? []) as any[]) clients.set(c.id, c.name);
    }
    const people = s.people.slice(0, 200).map(p => {
      const conv = p.conversation_id ? convs.get(p.conversation_id) : null;
      const clientId = p.client_id ?? conv?.client_id ?? null;
      const web = String(conv?.phone ?? '').startsWith('web:');
      return {
        ...p, client_id: clientId, client_name: clientId ? clients.get(clientId) ?? null : null,
        name: (clientId && clients.get(clientId)) || conv?.contact_data?.name || (conv ? (web ? 'Visitante de la web' : `Termina en ${String(conv.phone).slice(-3)}`) : 'Conversación borrada'),
        channel: conv ? (web ? 'web' : 'whatsapp') : null,
        gone: !!p.conversation_id && !conv,
      };
    });
    const web = new Set([...convs.values()].filter(c => String(c.phone).startsWith('web:')).map(c => c.id as string));
    const [messages, ycloud] = await Promise.all([this.messages(tenantId, start, end), this.ycloudBalance()]);
    return { ready: true, from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10), ...s, people, by_channel: byChannel(rows, web), messages, ycloud };
  }

  /** Mensajes enviados en el periodo: por el agente, a mano, plantillas; y aparte los del chat de la web, que no pasan por WhatsApp. */
  private async messages(tenantId: string, start: string, end: string) {
    const n = async (f: (q: any) => any) => {
      const { count } = await f(this.sb.from('whatsapp_messages').select('id, whatsapp_conversations!inner(phone)', { count: 'exact', head: true })
        .eq('tenant_id', tenantId).eq('direction', 'outbound').gte('created_at', start).lt('created_at', end));
      return count ?? 0;
    };
    const wa = (q: any) => q.not('whatsapp_conversations.phone', 'like', 'web:%');
    try {
      const [agent, manual, templates, web, received] = await Promise.all([
        n(q => wa(q).eq('is_ai', true)),
        n(q => wa(q).eq('is_ai', false).neq('message_type', 'template')),
        n(q => wa(q).eq('message_type', 'template')),
        n(q => q.like('whatsapp_conversations.phone', 'web:%')),
        this.sb.from('whatsapp_messages').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('direction', 'inbound').gte('created_at', start).lt('created_at', end).then(r => r.count ?? 0),
      ]);
      return { whatsapp_sent: agent + manual + templates, agent, manual, templates, web, received };
    } catch { return null; }
  }

  /** Saldo de la cuenta de YCloud, para ver de un vistazo si queda crédito. */
  private async ycloudBalance(): Promise<{ amount: number; currency: string } | null> {
    try {
      // Se resuelve al usarlo: el módulo de WhatsApp depende de este y no al revés.
      const yc: any = this.moduleRef?.get(YCloudProviderService, { strict: false });
      const b = await yc?.getBalance?.();
      return b && Number.isFinite(Number(b.amount)) ? { amount: Number(b.amount), currency: String(b.currency ?? 'USD') } : null;
    } catch { return null; }
  }

  private brief(rows: CostRow[]) {
    const s = summarize(rows);
    return { totals: s.totals, by_kind: s.by_kind, first: rows[0]?.created_at ?? null, last: rows[rows.length - 1]?.created_at ?? null };
  }

  async conversation(tenantId: string, id: string) {
    if (!UUID.test(id) || !(await this.isReady())) return { ready: false, totals: [], by_kind: [] };
    return { ready: true, ...this.brief(await this.rows(tenantId, q => q.eq('conversation_id', id))) };
  }

  async client(tenantId: string, id: string) {
    if (!UUID.test(id) || !(await this.isReady())) return { ready: false, totals: [], by_kind: [] };
    const { data } = await this.sb.from('whatsapp_conversations').select('id').eq('tenant_id', tenantId).eq('client_id', id).limit(50);
    const ids = ((data ?? []) as any[]).map(c => c.id);
    const rows = await this.rows(tenantId, q => ids.length ? q.or(`client_id.eq.${id},conversation_id.in.(${ids.join(',')})`) : q.eq('client_id', id));
    return { ready: true, ...this.brief(rows) };
  }
}

/** Costes de IA y de WhatsApp. Todo, también la lectura, es solo del administrador. */
@Controller('costs')
@Roles(UserRole.ADMIN)
export class CostsController {
  constructor(private readonly costs: CostsService) {}

  /** La pantalla la usa para saber si enseña el menú: a quien no es administrador le responde 403. */
  @Get('access')
  async access() { return { ok: true, ready: await this.costs.isReady() }; }

  @Get('summary')
  summary(@CurrentUser() u: AuthUser, @Query('from') from?: string, @Query('to') to?: string) { return this.costs.summary(u.tenantId, from, to); }

  @Get('conversation/:id')
  conversation(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.costs.conversation(u.tenantId, id); }

  @Get('client/:id')
  client(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.costs.client(u.tenantId, id); }
}

@Global()
@Module({ controllers: [CostsController], providers: [CostsService, SupabaseAdminProvider], exports: [CostsService] })
export class CostsModule {}
