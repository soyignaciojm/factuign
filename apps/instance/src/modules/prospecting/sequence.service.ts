import { Injectable, Inject, BadRequestException, NotFoundException, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SupabaseClient } from '@supabase/supabase-js';
import { randomBytes } from 'crypto';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { NotificationsService } from '../notifications/notifications.service';
import { WhatsappInboxService } from '../whatsapp/whatsapp-inbox.service';
import { YCloudProviderService } from '../whatsapp/ycloud-provider.service';
import { EmailInboxService } from '../email-inbox/email-inbox.service';
import { suppressedReason, isOwnSite, phoneE164, type Suppressed } from './prospecting.util';
import {
  cleanSequence, fillVars, buildEmail, nextAction, inSendWindow, dayStart, isAutomatedHit, matchReplies, seqSummary,
  type Sequence, type SeqState, type SeqStep,
} from './sequence.util';

const TZ = () => process.env.BUSINESS_TZ || 'Europe/Madrid';
const CLOSED_STAGES = ['cita', 'no_interesado', 'descartado'];
const MAX_PER_TICK = 3;          // envíos por pasada (cada 5 min): los correos salen espaciados, no en ráfaga
const EMPTY: Sequence = { steps: [], link: '', link_text: 'Ver cómo funciona', daily_limit: 20, paused: false };

/**
 * Secuencia de mensajes de prospección: correos con seguimiento y plantillas de WhatsApp.
 * Un negocio solo entra cuando el administrador lo mete; se para sola si responde, se da de baja o se cierra.
 */
@Injectable()
export class SequenceService implements OnModuleInit {
  private readonly logger = new Logger(SequenceService.name);
  private ready: boolean | null = null;
  private busy = false;
  private inboxWarned = false;

  constructor(
    @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient,
    private readonly notifications: NotificationsService,
    private readonly inbox: WhatsappInboxService,
    private readonly ycloud: YCloudProviderService,
    private readonly mail: EmailInboxService,
  ) {}

  onModuleInit() {
    // Un WhatsApp de un negocio que está en una secuencia cuenta como respuesta. El agente sigue contestando.
    this.inbox.inboundHooks.push(async e => { await this.onWhatsapp(e.tenantId, e.conv?.phone).catch(err => this.logger.warn(`respuesta por WhatsApp: ${err.message}`)); return false; });
  }

  private enabled(): boolean { return (process.env.PROSPECTING || '').trim().toLowerCase() === 'on'; }

  /** ¿Están las columnas de la secuencia (migración 042)? */
  async isReady(): Promise<boolean> {
    if (this.ready) return true;
    if (!this.enabled()) return false;
    const { error } = await this.sb.from('prospect_leads').select('seq_state').limit(1);
    this.ready = !error;
    return this.ready;
  }

  private async guard() {
    if (!this.enabled()) throw new NotFoundException();
    if (!(await this.isReady())) throw new BadRequestException('Falta actualizar la base de datos para las secuencias (migración 042).');
  }

  private base(): string { return (process.env.APP_URL ?? '').replace(/\/$/, ''); }
  private urls(token: string) {
    const b = this.base();
    return { click: `${b}/api/p/c/${token}`, pixel: `${b}/api/p/o/${token}.gif`, unsub: `${b}/api/p/baja/${token}` };
  }

  private async campaign(tenantId: string, id: string) {
    const { data } = await this.sb.from('prospect_campaigns').select('id, name, sequence').eq('tenant_id', tenantId).eq('id', id).maybeSingle();
    if (!data) throw new NotFoundException('No existe esa búsqueda.');
    return data as { id: string; name: string; sequence: Sequence | null };
  }
  private seqOf(c: { sequence: Sequence | null }): Sequence { return { ...EMPTY, ...(c.sequence ?? {}), steps: c.sequence?.steps ?? [] }; }

  /* ── Definición ───────────────────────────────────────────── */

  async get(tenantId: string, campaignId: string) {
    await this.guard();
    const c = await this.campaign(tenantId, campaignId);
    const { data: leads } = await this.sb.from('prospect_leads')
      .select('id, name, city, stage, emails, phone_e164, phone_kind, wa_consent_at, seq_state, seq_next_at, seq')
      .eq('tenant_id', tenantId).eq('campaign_id', campaignId).order('score', { ascending: false }).limit(500);
    const rows = leads ?? [];
    let templates: { name: string; params: number; text: string }[] = [], templatesError = '';
    try {
      templates = (await this.ycloud.listApprovedTemplates()).map((t: any) => {
        const body = String((t.components ?? []).find((x: any) => x.type === 'BODY')?.text ?? '');
        return { name: String(t.name), params: new Set([...body.matchAll(/\{\{(\d+)\}\}/g)].map(m => m[1])).size, text: body.slice(0, 600) };
      });
    } catch (e: any) { templatesError = 'No se han podido leer las plantillas de WhatsApp (revisa YCloud en Configuración → Integraciones).'; }
    return {
      campaign: { id: c.id, name: c.name }, sequence: this.seqOf(c), summary: seqSummary(rows as any),
      in_window: inSendWindow(new Date(), TZ()), smtp: !!(process.env.SMTP_HOST && process.env.SMTP_USER), templates, templates_error: templatesError,
      people: rows.filter(l => l.seq_state).map(l => this.personRow(l)),
      candidates: { total: rows.length, with_email: rows.filter(l => (l.emails ?? []).length).length, wa_consent: rows.filter(l => l.wa_consent_at).length },
    };
  }

  private personRow(l: any) {
    const s: SeqState = l.seq ?? {};
    return {
      id: l.id, name: l.name, city: l.city, stage: l.stage, state: l.seq_state, next_at: l.seq_state === 'activo' ? l.seq_next_at : null,
      sent: (s.sent ?? []).length, last_sent_at: s.last_sent_at ?? null, opened_approx: !!s.opened_at, clicked_at: s.clicked_at ?? null,
      replied_at: s.replied_at ?? null, replied_via: s.replied_via ?? null, stopped_reason: s.stopped_reason ?? '', error: s.error ?? '',
      skipped: (s.skipped ?? []).map(k => k.reason),
    };
  }

  async save(tenantId: string, campaignId: string, dto: any) {
    await this.guard();
    const c = await this.campaign(tenantId, campaignId);
    let sequence: Sequence;
    try { sequence = cleanSequence(dto, c.sequence); } catch (e: any) { throw new BadRequestException(e.message); }
    const { error } = await this.sb.from('prospect_campaigns').update({ sequence }).eq('id', c.id);
    if (error) throw new BadRequestException(error.message);
    return { ok: true, sequence };
  }

  async pause(tenantId: string, campaignId: string, paused: boolean) {
    await this.guard();
    const c = await this.campaign(tenantId, campaignId);
    const sequence = { ...this.seqOf(c), paused: !!paused };
    await this.sb.from('prospect_campaigns').update({ sequence }).eq('id', c.id);
    return { ok: true, paused: sequence.paused };
  }

  /* ── Meter negocios ───────────────────────────────────────── */

  /**
   * Meter negocios en la secuencia. Sin `confirm` no cambia nada: devuelve a quién iría, a quién no (y por qué)
   * y los textos tal como le saldrían al primero. Con `confirm` los mete y el primer mensaje sale en la siguiente pasada.
   */
  async enroll(tenantId: string, campaignId: string, dto: { ids?: string[]; stage?: string; confirm?: boolean }, author: string) {
    await this.guard();
    const c = await this.campaign(tenantId, campaignId);
    const seq = this.seqOf(c);
    if (!seq.steps.length) throw new BadRequestException('Esta búsqueda todavía no tiene mensajes en la secuencia.');
    let q = this.sb.from('prospect_leads').select('*').eq('tenant_id', tenantId).eq('campaign_id', campaignId).limit(500);
    const ids = (Array.isArray(dto.ids) ? dto.ids : []).filter(x => /^[0-9a-f-]{36}$/i.test(String(x))).slice(0, 200);
    if (ids.length) q = q.in('id', ids);
    else if (dto.stage && ['nuevo', 'volver', 'interesado'].includes(dto.stage)) q = q.eq('stage', dto.stage);
    else throw new BadRequestException('Indica qué negocios: una lista, o todos los que estén en «nuevo», «volver» o «interesado».');
    const [{ data: leads }, { data: supp }] = await Promise.all([q, this.sb.from('prospect_suppression').select('place_id, email, domain, phone, reason').eq('tenant_id', tenantId).limit(10000)]);
    const list: Suppressed[] = supp ?? [];
    const needsEmail = seq.steps[0].channel === 'email';
    const yes: any[] = [], no: { name: string; reason: string }[] = [];
    for (const l of leads ?? []) {
      const emails: string[] = l.emails ?? [];
      const why = l.seq_state === 'activo' ? 'Ya está en la secuencia'
        : l.seq_state ? 'Ya pasó por la secuencia'
        : CLOSED_STAGES.includes(l.stage) ? 'Está cerrado (cita, no interesado o descartado)'
        : suppressedReason(l, emails, list) ? 'Está en la lista de no molestar'
        : needsEmail && !emails.length ? 'No tiene correo'
        : !needsEmail && !l.wa_consent_at ? 'No ha dado permiso para WhatsApp'
        : '';
      if (why) no.push({ name: l.name, reason: why }); else yes.push(l);
    }
    const preview = yes[0] ? seq.steps.map((s, i) => this.renderStep(s, i, yes[0], seq)) : [];
    const result = {
      campaign: c.name, will: yes.length, people: yes.map(l => ({ id: l.id, name: l.name, to: (l.emails ?? [])[0] ?? '' })), excluded: no,
      preview_for: yes[0]?.name ?? '', preview, daily_limit: seq.daily_limit, paused: seq.paused, done: false,
      note: 'Los mensajes salen de lunes a viernes de 9 a 19 h, espaciados. Se para sola si el negocio responde o se da de baja.',
    };
    if (!dto.confirm || !yes.length) return result;
    if (needsEmail && !(process.env.SMTP_HOST && process.env.SMTP_USER)) throw new BadRequestException('El correo saliente no está configurado (Configuración → Integraciones).');
    const now = new Date().toISOString();
    for (const l of yes) {
      const state: SeqState = { enrolled_at: now, step: 0, last_sent_at: null, sent: [], skipped: [] };
      await this.sb.from('prospect_leads').update({
        seq_state: 'activo', seq_next_at: now, seq_token: l.seq_token || randomBytes(16).toString('hex'), seq: state, updated_at: now,
        history: [...(l.history ?? []), { at: now, type: 'secuencia', note: 'Entra en la secuencia de mensajes', by: author }].slice(-50),
      }).eq('id', l.id).is('seq_state', null);
    }
    return { ...result, done: true };
  }

  private renderStep(s: SeqStep, i: number, l: any, seq: Sequence) {
    const when = i === 0 ? 'Al entrar' : `${s.wait_days} día${s.wait_days === 1 ? '' : 's'} después`;
    const cond = s.when === 'clic' ? 'Solo si pulsó el enlace' : s.when === 'sin_clic' ? 'Solo si no pulsó el enlace' : '';
    if (s.channel === 'email') {
      return { n: i + 1, channel: 'email', when, cond, subject: fillVars(s.subject, l), text: buildEmail({ body: s.body, lead: l, linkUrl: seq.link, linkText: seq.link_text, unsubUrl: '(enlace de baja)' }).text };
    }
    return { n: i + 1, channel: 'whatsapp', when, cond: [cond, 'Solo a quien dio permiso'].filter(Boolean).join(' · '), subject: '', text: `Plantilla «${s.template}»${s.params.length ? `: ${s.params.map(p => fillVars(p, l)).join(' | ')}` : ''}` };
  }

  async stop(tenantId: string, leadId: string, reason = 'manual') {
    await this.guard();
    const { data: l } = await this.sb.from('prospect_leads').select('id, seq_state, seq').eq('tenant_id', tenantId).eq('id', leadId).maybeSingle();
    if (!l) throw new NotFoundException();
    if (l.seq_state !== 'activo') return { ok: true, changed: false };
    await this.sb.from('prospect_leads').update({ seq_state: 'parado', seq_next_at: null, seq: { ...(l.seq ?? {}), stopped_reason: reason } }).eq('id', l.id);
    return { ok: true, changed: true };
  }

  /** Apunta (o quita) que el negocio dio permiso para escribirle por WhatsApp. Lo marca la persona, nunca el programa. */
  async setWaConsent(tenantId: string, leadId: string, on: boolean, author: string) {
    await this.guard();
    const { data: l } = await this.sb.from('prospect_leads').select('id, history').eq('tenant_id', tenantId).eq('id', leadId).maybeSingle();
    if (!l) throw new NotFoundException();
    const now = new Date().toISOString();
    const { data, error } = await this.sb.from('prospect_leads').update({
      wa_consent_at: on ? now : null, updated_at: now,
      history: [...(l.history ?? []), { at: now, type: 'whatsapp', note: on ? 'Dio permiso para escribirle por WhatsApp' : 'Se retira el permiso de WhatsApp', by: author }].slice(-50),
    }).eq('id', l.id).select().single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  /* ── Motor ────────────────────────────────────────────────── */

  @Cron('30 */5 * * * *')
  async tick(): Promise<void> {
    if (this.busy || !(await this.isReady())) return;
    const now = new Date();
    if (!inSendWindow(now, TZ())) return;
    this.busy = true;
    try { await this.runDue(now); }
    catch (e: any) { this.logger.warn(`secuencias: ${e.message}`); }
    finally { this.busy = false; }
  }

  /** Una pasada: como mucho MAX_PER_TICK envíos. Público para las pruebas. */
  async runDue(now: Date): Promise<number> {
    const { data: due } = await this.sb.from('prospect_leads').select('*').eq('seq_state', 'activo').lte('seq_next_at', now.toISOString()).order('seq_next_at').limit(40);
    if (!due?.length) return 0;
    const camps = new Map<string, { name: string; seq: Sequence; sentToday: number } | null>();
    let sent = 0;
    for (const l of due) {
      if (sent >= MAX_PER_TICK) break;
      if (!camps.has(l.campaign_id)) {
        const { data: c } = await this.sb.from('prospect_campaigns').select('id, name, sequence').eq('id', l.campaign_id).maybeSingle();
        if (!c) camps.set(l.campaign_id, null);
        else {
          const { count } = await this.sb.from('prospect_leads').select('id', { count: 'exact', head: true }).eq('campaign_id', l.campaign_id).gte('seq_last_sent_at', dayStart(now, TZ()).toISOString());
          camps.set(l.campaign_id, { name: c.name, seq: this.seqOf(c as any), sentToday: count ?? 0 });
        }
      }
      const camp = camps.get(l.campaign_id);
      if (!camp) { await this.finish(l, 'parado', 'La búsqueda ya no existe'); continue; }
      if (camp.seq.paused) continue;
      if (CLOSED_STAGES.includes(l.stage)) { await this.finish(l, 'parado', 'cerrado'); continue; }

      const st: SeqState = { sent: [], skipped: [], ...(l.seq ?? {}) };
      const facts = { hasEmail: (l.emails ?? []).length > 0, hasPhone: !!l.phone_e164, waConsent: !!l.wa_consent_at };
      let act = nextAction(camp.seq, st, now.getTime(), facts);
      while (act.type === 'skip') {
        st.skipped.push({ step_id: act.step.id, reason: act.reason, at: now.toISOString() });
        st.step = act.index + 1;
        act = nextAction(camp.seq, st, now.getTime(), facts);
      }
      if (act.type === 'done') { await this.sb.from('prospect_leads').update({ seq_state: 'terminado', seq_next_at: null, seq: st }).eq('id', l.id); continue; }
      if (act.type === 'wait') { await this.sb.from('prospect_leads').update({ seq_next_at: new Date(act.at).toISOString(), seq: st }).eq('id', l.id); continue; }
      if (camp.sentToday >= camp.seq.daily_limit) continue;   // tope del día: se queda para mañana

      // Se reserva antes de enviar: si otra pasada coincidiera, no lo enviaría dos veces.
      const hold = new Date(now.getTime() + 20 * 60_000).toISOString();
      const { data: mine } = await this.sb.from('prospect_leads').update({ seq_next_at: hold }).eq('id', l.id).eq('seq_state', 'activo').eq('seq_next_at', l.seq_next_at).select('id');
      if (!mine?.length) continue;

      const res = await this.send(l, act.step, camp.seq).catch((e: any) => ({ ok: false as const, error: String(e?.message ?? 'error').slice(0, 200) }));
      if (!res.ok) {
        // Un fallo de envío no se reintenta a ciegas: se para ese negocio y se avisa.
        await this.sb.from('prospect_leads').update({ seq_state: 'parado', seq_next_at: null, seq: { ...st, stopped_reason: 'error', error: res.error } }).eq('id', l.id);
        await this.notify(l.tenant_id, 'error', l.name, `El ${act.step.channel === 'email' ? 'correo' : 'WhatsApp'} no ha salido: ${res.error}. Ese negocio queda fuera de la secuencia.`);
        continue;
      }
      const at = new Date().toISOString();
      st.sent.push({ step_id: act.step.id, channel: act.step.channel, at, to: res.to, ...(res.messageId ? { message_id: res.messageId } : {}) });
      st.last_sent_at = at; st.step = act.index + 1; delete st.error;
      const nxt = camp.seq.steps[st.step];
      await this.sb.from('prospect_leads').update({
        seq: st, seq_last_sent_at: at,
        ...(nxt ? { seq_next_at: new Date(Date.parse(at) + nxt.wait_days * 86_400_000).toISOString() } : { seq_state: 'terminado', seq_next_at: null }),
        history: [...(l.history ?? []), { at, type: 'secuencia', note: act.step.channel === 'email' ? `Correo enviado: «${fillVars(act.step.subject, l)}»` : `WhatsApp enviado (plantilla ${act.step.template})`, by: 'secuencia' }].slice(-50),
      }).eq('id', l.id);
      camp.sentToday++; sent++;
    }
    return sent;
  }

  private async finish(l: any, state: 'parado' | 'terminado', reason: string) {
    await this.sb.from('prospect_leads').update({ seq_state: state, seq_next_at: null, seq: { ...(l.seq ?? {}), stopped_reason: reason } }).eq('id', l.id);
  }

  private async send(l: any, step: SeqStep, seq: Sequence): Promise<{ ok: true; to: string; messageId?: string } | { ok: false; error: string }> {
    if (step.channel === 'email') {
      const to = String((l.emails ?? [])[0] ?? '');
      const u = this.urls(l.seq_token);
      const mail = buildEmail({ body: step.body, lead: l, linkUrl: seq.link ? u.click : '', linkText: seq.link_text, unsubUrl: u.unsub, pixelUrl: u.pixel });
      const r = await this.notifications.sendProspectEmail({ to, subject: fillVars(step.subject, l), html: mail.html, text: mail.text, unsubUrl: u.unsub });
      return r.ok ? { ok: true, to, messageId: r.messageId } : { ok: false, error: r.error ?? 'error' };
    }
    const conv: any = await this.inbox.getOrCreateConversation(l.tenant_id, l.phone_e164);
    await this.inbox.sendTemplateFull(l.tenant_id, conv.id, step.template, { params: step.params.map(p => fillVars(p, l)) });
    return { ok: true, to: l.phone_e164 };
  }

  private async notify(tenantId: string, kind: 'reply' | 'click' | 'unsub' | 'error', business: string, detail: string) {
    try {
      const { data: t } = await this.sb.from('tenants').select('email, primary_color').eq('id', tenantId).maybeSingle();
      const to = process.env.LEAD_NOTIFY_EMAIL || t?.email;
      if (to) await this.notifications.sendProspectNoticeEmail({ to, primaryColor: t?.primary_color, kind, business, detail, url: `${this.base()}/prospeccion` });
    } catch (e: any) { this.logger.warn(`aviso de prospección: ${e.message}`); }
  }

  /* ── Respuestas ───────────────────────────────────────────── */

  private async markReplied(l: any, via: 'email' | 'whatsapp', at: string) {
    const st: SeqState = l.seq ?? {};
    if (st.replied_at) return;
    await this.sb.from('prospect_leads').update({
      seq_state: l.seq_state === 'activo' ? 'parado' : l.seq_state, seq_next_at: null,
      seq: { ...st, replied_at: at, replied_via: via, ...(l.seq_state === 'activo' ? { stopped_reason: 'respuesta' } : {}) }, updated_at: new Date().toISOString(),
      history: [...(l.history ?? []), { at, type: 'secuencia', note: `Ha respondido por ${via === 'email' ? 'correo' : 'WhatsApp'}`, by: 'secuencia' }].slice(-50),
    }).eq('id', l.id);
    await this.notify(l.tenant_id, 'reply', l.name, via === 'email'
      ? 'Ha contestado a tu correo. La secuencia se ha parado para ese negocio. Tienes su respuesta en «Correos».'
      : 'Te ha escrito por WhatsApp. La secuencia se ha parado para ese negocio. Tienes la conversación en «Chats».');
  }

  /** Cada 10 minutos se mira el buzón: quien contesta sale de la secuencia. */
  @Cron('50 */10 * * * *')
  async checkReplies(): Promise<void> {
    if (!(await this.isReady())) return;
    try {
      const since = new Date(Date.now() - 45 * 86_400_000).toISOString();
      const { data: leads } = await this.sb.from('prospect_leads').select('id, tenant_id, name, emails, domain, seq_state, seq, history').not('seq_state', 'is', null).gte('seq_last_sent_at', since).limit(500);
      const open = (leads ?? []).filter(l => !l.seq?.replied_at && (l.seq?.sent ?? []).some((s: any) => s.channel === 'email'));
      if (!open.length) return;
      let box: any;
      try { box = await this.mail.mailbox(open[0].tenant_id, 'inbox', 100); }
      catch (e: any) { if (!this.inboxWarned) { this.inboxWarned = true; this.logger.warn(`No se pueden detectar respuestas por correo: ${e.message}`); } return; }
      const hits = matchReplies(open.map(l => ({ id: l.id, emails: l.emails ?? [], domain: l.domain ?? '', first_sent_at: l.seq.sent[0].at })), box.messages ?? []);
      for (const l of open) { const at = hits.get(l.id); if (at) await this.markReplied(l, 'email', at); }
    } catch (e: any) { this.logger.warn(`respuestas: ${e.message}`); }
  }

  private async onWhatsapp(tenantId: string, phone: unknown) {
    if (!this.ready) return;
    const p = phoneE164(phone) || phoneE164(`+${String(phone ?? '').replace(/\D/g, '')}`);
    if (!p) return;
    const { data: leads } = await this.sb.from('prospect_leads').select('id, tenant_id, name, seq_state, seq, history').eq('tenant_id', tenantId).eq('phone_e164', p).not('seq_state', 'is', null).limit(3);
    for (const l of leads ?? []) if ((l.seq?.sent ?? []).length) await this.markReplied(l, 'whatsapp', new Date().toISOString());
  }

  /* ── Enlaces públicos (clic, apertura y baja) ─────────────── */

  private async byToken(token: string) {
    if (!/^[0-9a-f]{32}$/.test(String(token ?? '')) || !(await this.isReady())) return null;
    const { data } = await this.sb.from('prospect_leads').select('*').eq('seq_token', token).maybeSingle();
    return data;
  }
  private msSinceSend(l: any): number { const at = Date.parse(l?.seq?.last_sent_at ?? ''); return at ? Date.now() - at : Infinity; }

  /** Clic en el enlace del correo: devuelve a dónde llevar a la persona. Un clic de una máquina no se cuenta. */
  async click(token: string, ua?: string): Promise<string | null> {
    const l = await this.byToken(token);
    if (!l) return null;
    const { data: c } = await this.sb.from('prospect_campaigns').select('sequence').eq('id', l.campaign_id).maybeSingle();
    const link = String((c?.sequence as any)?.link ?? '');
    if (!/^https:\/\//i.test(link)) return null;
    if (!isAutomatedHit(ua, this.msSinceSend(l), 'click')) {
      const st: SeqState = l.seq ?? {}, first = !st.clicked_at, now = new Date().toISOString();
      await this.sb.from('prospect_leads').update({
        seq: { ...st, clicked_at: st.clicked_at ?? now, clicks: (st.clicks ?? 0) + 1 },
        ...(first ? { history: [...(l.history ?? []), { at: now, type: 'secuencia', note: 'Ha pulsado el enlace del correo', by: 'secuencia' }].slice(-50) } : {}),
      }).eq('id', l.id);
      if (first) await this.notify(l.tenant_id, 'click', l.name, 'Ha abierto el enlace que le enviaste. Es buen momento para llamar o pasar a verle.');
    }
    return link;
  }

  /** Apertura (imagen invisible). Dato orientativo: muchos programas de correo la cargan sin que nadie lea. */
  async open(token: string, ua?: string): Promise<void> {
    const l = await this.byToken(token);
    if (!l || isAutomatedHit(ua, this.msSinceSend(l), 'open')) return;
    const st: SeqState = l.seq ?? {};
    await this.sb.from('prospect_leads').update({ seq: { ...st, opened_at: st.opened_at ?? new Date().toISOString(), opens: (st.opens ?? 0) + 1 } }).eq('id', l.id);
  }

  async unsubInfo(token: string): Promise<{ name: string; done: boolean } | null> {
    const l = await this.byToken(token);
    return l ? { name: l.name, done: l.seq?.stopped_reason === 'baja' } : null;
  }

  /** Baja: fuera de la secuencia y a la lista de no molestar (no vuelve a salir en ninguna búsqueda). */
  async unsubscribe(token: string): Promise<boolean> {
    const l = await this.byToken(token);
    if (!l) return false;
    if (l.seq?.stopped_reason === 'baja') return true;
    const now = new Date().toISOString();
    await this.sb.from('prospect_leads').update({
      seq_state: 'parado', seq_next_at: null, seq: { ...(l.seq ?? {}), stopped_reason: 'baja' }, stage: 'no_interesado', updated_at: now,
      history: [...(l.history ?? []), { at: now, type: 'no_interesado', note: 'Se ha dado de baja desde el correo', by: 'secuencia' }].slice(-50),
    }).eq('id', l.id);
    const emails: string[] = (l.emails ?? []).length ? l.emails : [null];
    await this.sb.from('prospect_suppression').insert(emails.map((email, i) => ({
      tenant_id: l.tenant_id, place_id: i === 0 ? l.place_id : null, phone: i === 0 ? (l.phone_e164 || null) : null, name: l.name, reason: 'baja',
      domain: i === 0 && isOwnSite(l.domain) ? l.domain : null, email,
    })));
    await this.notify(l.tenant_id, 'unsub', l.name, 'Ha pedido no recibir más correos. Queda fuera de la secuencia y en la lista de no molestar.');
    return true;
  }
}
