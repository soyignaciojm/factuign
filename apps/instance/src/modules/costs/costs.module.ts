import { BadRequestException, Body, Controller, Get, Global, Inject, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit, Param, Put, Query } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { NotificationsService } from '../notifications/notifications.service';
import { ModuleRef } from '@nestjs/core';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN, SupabaseAdminProvider } from '../../config/supabase.provider';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole } from '../auth/types';
import type { AuthUser } from '../auth/types';
import { aiCost, audioCost, byChannel, creditBalance, prospectingBreakdown, searchRows, providerSpent, OPENAI_BILLING_URL, CLAUDE_BILLING_URL, type CreditProvider, roughTokens, summarize, whatsappCharge, type CostRow } from './costs.util';
import { mainProvider, openaiKey } from '../whatsapp/agent-model.util';
import { setAiDownSink, setCostSink, setSearchCostSink, type AiCostEvent, type AiDownEvent, type SearchCostEvent } from './track';
import { KIND_PROSPECT_SEARCH } from './costs.util';
import { YCloudProviderService } from '../whatsapp/ycloud-provider.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COLS = 'created_at, source, kind, model, conversation_id, client_id, tokens_in, tokens_cached, tokens_out, amount, currency, estimated';
export const COSTS_MISSING = 'El control de costes todavía no guarda nada: falta ejecutar en Supabase la migración 039_usage_costs.sql.';

interface CreditFile {
  amount?: number; since?: string; alert_below?: number; low_alert_at?: string; down_alert_at?: string;
  problem?: { why: 'credit' | 'key'; reason: string; at: string; backup: boolean; by?: string };
}
/** Lo anotado de cada cuenta: OpenAI en la raíz (como siempre ha estado) y Claude en su propio apartado. */
interface CreditStore extends CreditFile { claude?: CreditFile }
const CREDIT = {
  openai: { name: 'OpenAI', url: OPENAI_BILLING_URL },
  claude: { name: 'Claude', url: CLAUDE_BILLING_URL },
} as const;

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

  onModuleInit() { setCostSink(e => { void this.recordAi(e); }); setAiDownSink(e => { void this.aiDown(e); }); setSearchCostSink(e => { void this.recordSearch(e); }); }
  onModuleDestroy() { setCostSink(null); setAiDownSink(null); setSearchCostSink(null); }

  // ── Crédito de la IA que contesta (Claude si hay clave suya; si no, OpenAI) ──────────────────────────────────────────────────────────────────────────────────────
  // Ninguno de los dos deja consultar el saldo con la clave de la API. Se anota el saldo que marca su página y el programa
  // le va restando lo que gasta (lo apuntado en `usage_costs`). Es una estimación: no ve lo gastado con esa misma
  // cuenta desde otros programas. Lo que sí es seguro es el aviso: cuando el proveedor responde «sin crédito», se sabe.
  private readonly creditFile = join(process.cwd(), 'ai-credit.json');
  private readStore(): CreditStore {
    try { return existsSync(this.creditFile) ? (JSON.parse(readFileSync(this.creditFile, 'utf8')) as CreditStore) : {}; }
    catch (e: any) { this.logger.error(`ai-credit.json ilegible: ${e.message}`); return {}; }
  }
  private readCredit(p: CreditProvider): CreditFile { const s = this.readStore(); if (p === 'claude') return s.claude ?? {}; const { claude, ...openai } = s; return openai; }
  private writeCredit(p: CreditProvider, c: CreditFile) {
    const s = this.readStore();
    const next: CreditStore = p === 'claude' ? { ...s, claude: c } : { ...c, ...(s.claude ? { claude: s.claude } : {}) };
    writeFileSync(this.creditFile, JSON.stringify(next, null, 2), { mode: 0o600 });
  }

  async aiCredit(tenantId: string, p: CreditProvider = mainProvider()) {
    const c = this.readCredit(p);
    const alert_below = Number.isFinite(Number(c.alert_below)) ? Number(c.alert_below) : 5;
    const recent = c.problem && Date.now() - Date.parse(c.problem.at) < 24 * 3600_000 ? c.problem : null;
    const base = { provider: p, provider_name: CREDIT[p].name, topup_url: CREDIT[p].url, alert_below, backup: !!this.backupName(p), backup_name: this.backupName(p), problem: recent, currency: 'USD' };
    if (!Number.isFinite(Number(c.amount)) || !c.since) return { ...base, set: false as const };
    const tracking = await this.isReady();
    const rows = tracking ? await this.rows(tenantId, q => q.eq('source', 'ai').gte('created_at', c.since)) : [];
    const spent = providerSpent(rows, p);
    const balance = creditBalance(Number(c.amount), spent);
    return { ...base, set: true as const, amount: Number(c.amount), since: c.since, spent, balance, low: balance <= alert_below, tracking };
  }

  /** Quién contesta al cliente si el proveedor principal no puede. */
  private backupName(p: CreditProvider): string {
    if (p === 'claude' && openaiKey()) return 'OpenAI';
    return (process.env.GOOGLE_AI_API_KEY || '').trim() ? 'la IA de apoyo de Google' : '';
  }

  /** `set` = «en la cuenta pone que tengo X»; `add` = «acabo de añadir X» (se suma al saldo estimado). */
  async setAiCredit(tenantId: string, dto: { amount?: unknown; mode?: string; alert_below?: unknown }) {
    const p = mainProvider();
    const c = this.readCredit(p);
    if (dto.alert_below !== undefined && dto.alert_below !== null && dto.alert_below !== '') {
      const a = Number(String(dto.alert_below).replace(',', '.'));
      if (!(a >= 0 && a <= 100000)) throw new BadRequestException('El aviso tiene que ser una cantidad en dólares, por ejemplo 5.');
      c.alert_below = a;
    }
    if (dto.amount !== undefined && dto.amount !== null && dto.amount !== '') {
      const n = Number(String(dto.amount).replace(',', '.'));
      if (!(n >= 0 && n <= 1000000)) throw new BadRequestException('Escribe la cantidad en dólares, por ejemplo 20.');
      const now = await this.aiCredit(tenantId, p);
      c.amount = dto.mode === 'add' ? Math.round(((now.set ? now.balance : 0) + n) * 100) / 100 : n;
      c.since = new Date().toISOString();
      delete c.low_alert_at; delete c.down_alert_at; delete c.problem;
    }
    this.writeCredit(p, c);
    return this.aiCredit(tenantId, p);
  }

  private async notifyTarget(): Promise<{ to: string; color?: string; name?: string } | null> {
    const { data } = await this.sb.from('tenants').select('email, name, primary_color').limit(1).maybeSingle();
    const to = (process.env.LEAD_NOTIFY_EMAIL || '').trim() || String((data as any)?.email ?? '').trim();
    return to ? { to, color: (data as any)?.primary_color ?? undefined, name: (data as any)?.name ?? undefined } : null;
  }
  private mailer(): NotificationsService | null {
    try { return this.moduleRef?.get(NotificationsService, { strict: false }) ?? null; } catch { return null; }
  }
  private appUrl(): string { return String(process.env.APP_URL || 'http://localhost:4000').replace(/\/+$/, ''); }

  /** La IA principal ha dicho que no hay crédito (o que la clave no vale): correo al negocio, como mucho uno cada 6 horas. */
  async aiDown(e: AiDownEvent): Promise<void> {
    try {
      const p: CreditProvider = e.provider === 'claude' ? 'claude' : 'openai';
      // La reserva sin crédito no deja a nadie sin contestar mientras funcione la principal: basta con el registro.
      if (p !== mainProvider()) { this.logger.warn(`${CREDIT[p].name} (de reserva) no puede contestar: ${e.reason}`); return; }
      const c = this.readCredit(p);
      c.problem = { why: e.why, reason: String(e.reason ?? '').slice(0, 200), at: new Date().toISOString(), backup: !!e.backup, by: e.by };
      const due = !c.down_alert_at || Date.now() - Date.parse(c.down_alert_at) > 6 * 3600_000;
      if (due) c.down_alert_at = new Date().toISOString();
      this.writeCredit(p, c);
      this.logger.error(`${CREDIT[p].name} no contesta (${e.why === 'credit' ? 'sin crédito' : 'clave no válida'}): ${e.reason}. ${e.backup ? `Ha contestado ${e.by ?? 'la IA de apoyo'}.` : 'No ha contestado nadie.'}`);
      if (!due) return;
      const t = await this.notifyTarget();
      await this.mailer()?.sendAiCreditEmail({ to: t?.to ?? '', primaryColor: t?.color, kind: e.why === 'credit' ? 'out' : 'key', reason: c.problem.reason, backup: e.backup ? e.by ?? 'la IA de apoyo' : '', provider: CREDIT[p].name,
        topupUrl: CREDIT[p].url, settingsUrl: `${this.appUrl()}/settings?tab=integrations` });
    } catch (err: any) { this.logger.warn(`Aviso de crédito no enviado: ${err.message}`); }
  }

  /** Cada media hora: si el saldo estimado baja del aviso, un correo (uno por recarga). */
  @Cron('0 */30 * * * *')
  async creditWatch(): Promise<void> {
    try {
      const p = mainProvider();
      const c = this.readCredit(p);
      if (!Number.isFinite(Number(c.amount)) || !c.since || c.low_alert_at) return;
      const tenantId = await this.tenantId();
      if (!tenantId) return;
      const now = await this.aiCredit(tenantId, p);
      if (!now.set || !now.tracking || !now.low) return;
      const t = await this.notifyTarget();
      if (!t) return;
      await this.mailer()?.sendAiCreditEmail({ to: t.to, primaryColor: t.color, kind: 'low', balance: now.balance, backup: now.backup_name, provider: CREDIT[p].name,
        topupUrl: CREDIT[p].url, settingsUrl: `${this.appUrl()}/settings?tab=integrations` });
      const again = this.readCredit(p); again.low_alert_at = new Date().toISOString(); this.writeCredit(p, again);
    } catch (err: any) { this.logger.warn(`Revisión del crédito: ${err.message}`); }
  }

  async isReady(): Promise<boolean> {
    if (this.ready) return true;
    if (Date.now() - this.readyAt < 60000) return false;
    this.readyAt = Date.now();
    const { error } = await this.sb.from('usage_costs').select('id').limit(1);
    this.ready = !error;
    return this.ready;
  }

  /**
   * ¿Está la migración 044? Con ella cada búsqueda de negocios se apunta aquí (y sobrevive a repetirla o borrarla)
   * y cada gasto de Prospección dice de qué búsqueda es. Sin ella, el coste de las búsquedas se lee de la propia búsqueda.
   */
  private bySearch: boolean | null = null;
  private bySearchAt = 0;
  async hasSearchCosts(): Promise<boolean> {
    if (this.bySearch) return true;
    if (Date.now() - this.bySearchAt < 60000) return false;
    this.bySearchAt = Date.now();
    const { error } = await this.sb.from('usage_costs').select('search_id').limit(1);
    this.bySearch = !error;
    return this.bySearch;
  }

  /** Apunta lo que ha cobrado Apify por una ejecución (una fila por ejecución: repetir el aviso no duplica). */
  async recordSearch(e: SearchCostEvent): Promise<void> {
    try {
      if (!(await this.isReady()) || !(await this.hasSearchCosts())) return;
      const { error } = await this.sb.from('usage_costs').upsert({
        tenant_id: e.tenantId, source: 'apify', kind: KIND_PROSPECT_SEARCH, model: null, amount: Math.round(Number(e.usd) * 1e6) / 1e6, currency: 'USD', estimated: false,
        ref: `apify:${String(e.runId)}`.slice(0, 200), search_id: UUID.test(String(e.searchId)) ? e.searchId : null,
      }, { onConflict: 'ref' });
      if (error) this.logger.warn(`coste de la búsqueda no apuntado: ${error.message}`);
    } catch (err: any) { this.logger.warn(`coste de la búsqueda no apuntado: ${err?.message ?? err}`); }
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
        ...(e.searchId && UUID.test(e.searchId) && await this.hasSearchCosts() ? { search_id: e.searchId } : {}),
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
    // Con la migración 044 las búsquedas ya vienen en la tabla; sin ella se leen de cada búsqueda.
    const detailed = await this.hasSearchCosts();
    if (!detailed) rows.push(...await this.searchCosts(tenantId, start, end));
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
    return { ready: true, from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10), ...s, people, by_channel: byChannel(rows, web), prospecting: { ...prospectingBreakdown(rows), detailed }, messages, ycloud };
  }

  /**
   * Lo que costó cada búsqueda de negocios de Prospección (lo cobra Apify y queda guardado en la propia búsqueda).
   * Solo se usa mientras falte la migración 044 (con ella cada búsqueda queda apuntada en `usage_costs` al pagarse).
   */
  private async searchCosts(tenantId: string, start: string, end: string): Promise<CostRow[]> {
    try {
      const { data, error } = await this.sb.from('prospect_campaigns').select('cost_usd, finished_at, created_at').eq('tenant_id', tenantId).gt('cost_usd', 0).limit(2000);
      if (error) return [];
      return searchRows((data ?? []) as any[]).filter(r => r.created_at >= start && r.created_at < end);
    } catch { return []; }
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

  /** Saldo estimado de la IA que contesta, enlace para añadir crédito y si hay IA de apoyo. */
  @Get('ai-credit')
  aiCredit(@CurrentUser() u: AuthUser) { return this.costs.aiCredit(u.tenantId); }

  @Put('ai-credit')
  setAiCredit(@CurrentUser() u: AuthUser, @Body() body: any) { return this.costs.setAiCredit(u.tenantId, body ?? {}); }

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
