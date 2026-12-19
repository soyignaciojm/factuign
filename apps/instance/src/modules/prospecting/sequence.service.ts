import { Injectable, Inject, BadRequestException, NotFoundException, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SupabaseClient } from '@supabase/supabase-js';
import { randomBytes, randomUUID } from 'crypto';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { NotificationsService } from '../notifications/notifications.service';
import { WhatsappInboxService } from '../whatsapp/whatsapp-inbox.service';
import { YCloudProviderService } from '../whatsapp/ycloud-provider.service';
import { EmailInboxService } from '../email-inbox/email-inbox.service';
import { suppressedReason, isOwnSite, phoneE164, type Suppressed } from './prospecting.util';
import {
  cleanSequence, fillVars, buildEmail, nextAction, inSendWindow, dayStart, isAutomatedHit, matchReplies, seqSummary, asksToStop, withProspectMark, scheduleWaReport, afterWaReport, isWhatsappLink,
  type Sequence, type SeqState, type SeqStep,
} from './sequence.util';

const TZ = () => process.env.BUSINESS_TZ || 'Europe/Madrid';
const CLOSED_STAGES = ['cita', 'no_interesado', 'descartado'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_SEQUENCES = 30;
const MAX_PER_TICK = 3;          // envíos por pasada (cada 5 min): los correos salen espaciados, no en ráfaga
const EMPTY: Sequence = { steps: [], link: '', link_text: 'Ver cómo funciona', daily_limit: 20, paused: false, product: '', product_info: '' };

/**
 * Campañas de correo de prospección: secuencias de correos con seguimiento y plantillas de WhatsApp.
 * Cada campaña es una ficha propia (no va unida a una búsqueda) y en ella puede entrar un negocio de cualquier búsqueda.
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
    this.inbox.inboundHooks.push(async e => { await this.onWhatsapp(e.tenantId, e.conv?.phone, e.text, e.conv?.contact_data?._prospect_token, e.conv?.id).catch(err => this.logger.warn(`respuesta por WhatsApp: ${err.message}`)); return false; });
  }

  private enabled(): boolean { return (process.env.PROSPECTING || '').trim().toLowerCase() === 'on'; }

  /** ¿Están la tabla de campañas de correo y sus columnas (migraciones 042 y 043)? */
  async isReady(): Promise<boolean> {
    if (this.ready) return true;
    if (!this.enabled()) return false;
    const [a, b] = await Promise.all([this.sb.from('prospect_sequences').select('id').limit(1), this.sb.from('prospect_leads').select('seq_state, seq_id').limit(1)]);
    this.ready = !a.error && !b.error;
    return this.ready;
  }

  private async guard() {
    if (!this.enabled()) throw new NotFoundException();
    if (!(await this.isReady())) throw new BadRequestException('Falta actualizar la base de datos para las secuencias (migración 043).');
  }

  private base(): string { return (process.env.APP_URL ?? '').replace(/\/$/, ''); }
  private urls(token: string) {
    const b = this.base();
    return { click: `${b}/api/p/c/${token}`, pixel: `${b}/api/p/o/${token}.gif`, unsub: `${b}/api/p/baja/${token}` };
  }

  private async one(tenantId: string, id: string) {
    if (!UUID.test(String(id ?? ''))) throw new NotFoundException('No existe esa campaña de correo.');
    const { data } = await this.sb.from('prospect_sequences').select('id, name, definition').eq('tenant_id', tenantId).eq('id', id).maybeSingle();
    if (!data) throw new NotFoundException('No existe esa campaña de correo.');
    return data as { id: string; name: string; definition: Sequence | null };
  }
  private seqOf(c: { definition: Sequence | null }): Sequence { return { ...EMPTY, ...(c.definition ?? {}), steps: c.definition?.steps ?? [] }; }
  private cleanName(v: unknown): string {
    const name = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (name.length < 2) throw new BadRequestException('Ponle un nombre a la campaña.');
    return name;
  }
  private async templates() {
    try {
      const list = (await this.ycloud.listApprovedTemplates()).map((t: any) => {
        const body = String((t.components ?? []).find((x: any) => x.type === 'BODY')?.text ?? '');
        return { name: String(t.name), params: new Set([...body.matchAll(/\{\{(\d+)\}\}/g)].map(m => m[1])).size, text: body.slice(0, 600) };
      });
      return { templates: list, templates_error: '' };
    } catch { return { templates: [] as { name: string; params: number; text: string }[], templates_error: 'No se han podido leer las plantillas de WhatsApp (revisa YCloud en Configuración → Integraciones).' }; }
  }

  /* ── Definición ───────────────────────────────────────────── */

  /** Todas las campañas de correo, con un resumen de cómo va cada una. */
  async list(tenantId: string) {
    await this.guard();
    const [{ data: seqs }, { data: leads }] = await Promise.all([
      this.sb.from('prospect_sequences').select('id, name, definition, updated_at').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(MAX_SEQUENCES),
      this.sb.from('prospect_leads').select('seq_id, seq_state, seq').eq('tenant_id', tenantId).not('seq_id', 'is', null).limit(5000),
    ]);
    return (seqs ?? []).map((q: any) => {
      const d = this.seqOf(q), sum = seqSummary((leads ?? []).filter(l => l.seq_id === q.id) as any);
      return { id: q.id, name: q.name, steps: d.steps.length, first_channel: d.steps[0]?.channel ?? null, paused: d.paused, updated_at: q.updated_at,
        total: sum.total, active: sum.active, replied: sum.replied, clicked: sum.clicked };
    });
  }

  /** Crea una campaña. Puede nacer vacía (solo el nombre) para escribirla después. Crear no envía nada. */
  async create(tenantId: string, dto: any) {
    await this.guard();
    const name = this.cleanName(dto?.name);
    const { count } = await this.sb.from('prospect_sequences').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId);
    if ((count ?? 0) >= MAX_SEQUENCES) throw new BadRequestException(`Como mucho ${MAX_SEQUENCES} campañas de correo. Borra alguna que ya no uses.`);
    let definition: Sequence;
    try { definition = cleanSequence(dto ?? {}, null); } catch (e: any) { throw new BadRequestException(e.message); }
    const { data, error } = await this.sb.from('prospect_sequences').insert({ id: randomUUID(), tenant_id: tenantId, name, definition }).select('id, name, definition').single();
    if (error || !data) throw new BadRequestException(error?.message ?? 'No se ha podido crear.');
    return { ok: true, id: data.id as string, name, sequence: definition };
  }

  async get(tenantId: string, id: string) {
    await this.guard();
    const c = await this.one(tenantId, id);
    const { data: leads } = await this.sb.from('prospect_leads')
      .select('id, name, city, stage, seq_state, seq_next_at, seq')
      .eq('tenant_id', tenantId).eq('seq_id', id).order('seq_next_at', { ascending: false }).limit(500);
    const rows = leads ?? [];
    return {
      id: c.id, name: c.name, sequence: this.seqOf(c), summary: seqSummary(rows as any),
      in_window: inSendWindow(new Date(), TZ()), smtp: !!(process.env.SMTP_HOST && process.env.SMTP_USER), ...(await this.templates()),
      people: rows.filter(l => l.seq_state).map(l => this.personRow(l)),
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

  /** Guarda los mensajes (y el nombre, si viene). Guardar no envía nada. */
  async save(tenantId: string, id: string, dto: any) {
    await this.guard();
    const c = await this.one(tenantId, id);
    let sequence: Sequence;
    try { sequence = cleanSequence(dto, c.definition); } catch (e: any) { throw new BadRequestException(e.message); }
    const name = dto?.name === undefined ? c.name : this.cleanName(dto.name);
    const { error } = await this.sb.from('prospect_sequences').update({ definition: sequence, name, updated_at: new Date().toISOString() }).eq('id', c.id);
    if (error) throw new BadRequestException(error.message);
    return { ok: true, id: c.id, name, sequence };
  }

  async pause(tenantId: string, id: string, paused: boolean) {
    await this.guard();
    const c = await this.one(tenantId, id);
    const sequence = { ...this.seqOf(c), paused: !!paused };
    await this.sb.from('prospect_sequences').update({ definition: sequence }).eq('id', c.id);
    return { ok: true, paused: sequence.paused };
  }

  /** Borra la campaña. Los negocios que la tuvieran en marcha dejan de recibir mensajes. */
  async remove(tenantId: string, id: string) {
    await this.guard();
    const c = await this.one(tenantId, id);
    const { data: active } = await this.sb.from('prospect_leads').select('id, seq').eq('tenant_id', tenantId).eq('seq_id', c.id).eq('seq_state', 'activo').limit(1000);
    for (const l of active ?? []) await this.finish(l, 'parado', 'manual');
    const { error } = await this.sb.from('prospect_sequences').delete().eq('id', c.id);
    if (error) throw new BadRequestException(error.message);
    return { ok: true, stopped: (active ?? []).length };
  }

  /* ── Meter negocios ───────────────────────────────────────── */

  /**
   * Meter negocios (de cualquier búsqueda) en una campaña. Sin `confirm` no cambia nada: devuelve a quién iría, a quién no (y por qué)
   * y los textos tal como le saldrían al primero. Con `confirm` los mete y el primer mensaje sale en la siguiente pasada.
   */
  async enroll(tenantId: string, seqId: string, dto: { ids?: string[]; stage?: string; campaign_id?: string; confirm?: boolean }, author: string) {
    await this.guard();
    const c = await this.one(tenantId, seqId);
    const seq = this.seqOf(c);
    if (!seq.steps.length) throw new BadRequestException('Esta campaña todavía no tiene ningún mensaje escrito.');
    let q = this.sb.from('prospect_leads').select('*').eq('tenant_id', tenantId).limit(500);
    const ids = (Array.isArray(dto.ids) ? dto.ids : []).filter(x => UUID.test(String(x))).slice(0, 200);
    if (ids.length) q = q.in('id', ids);
    else if (dto.stage && ['nuevo', 'volver', 'interesado'].includes(dto.stage)) {
      q = q.eq('stage', dto.stage);
      if (dto.campaign_id && UUID.test(dto.campaign_id)) q = q.eq('campaign_id', dto.campaign_id);
    }
    else throw new BadRequestException('Indica qué negocios: una lista, o todos los que estén en «nuevo», «volver» o «interesado».');
    const [{ data: leads }, { data: supp }] = await Promise.all([q, this.sb.from('prospect_suppression').select('place_id, email, domain, phone, reason').eq('tenant_id', tenantId).limit(10000)]);
    const list: Suppressed[] = supp ?? [];
    const needsEmail = seq.steps[0].channel === 'email';
    const yes: any[] = [], no: { name: string; reason: string }[] = [];
    for (const l of leads ?? []) {
      const emails: string[] = l.emails ?? [];
      const why = l.seq_state === 'activo' ? (l.seq_id === c.id ? 'Ya está en esta campaña' : 'Ya está en otra campaña')
        : l.seq_state && (l.seq_id === c.id || !l.seq_id) ? 'Ya pasó por esta campaña'
        : CLOSED_STAGES.includes(l.stage) ? 'Está cerrado (cita, no interesado o descartado)'
        : suppressedReason(l, emails, list) ? 'Está en la lista de no molestar'
        : needsEmail && !emails.length ? 'No tiene correo'
        : !needsEmail && !l.wa_consent_at ? 'No ha dado permiso para WhatsApp'
        : '';
      if (why) no.push({ name: l.name, reason: why }); else yes.push(l);
    }
    const preview = yes[0] ? seq.steps.map((s, i) => this.renderStep(s, i, yes[0], seq)) : [];
    const result = {
      sequence_id: c.id, sequence_name: c.name, will: yes.length, people: yes.map(l => ({ id: l.id, name: l.name, to: (l.emails ?? [])[0] ?? '' })), excluded: no,
      preview_for: yes[0]?.name ?? '', preview, daily_limit: seq.daily_limit, paused: seq.paused, done: false,
      note: 'Los mensajes salen de lunes a viernes de 9 a 19 h, espaciados. Se para sola si el negocio responde o se da de baja.',
    };
    if (!dto.confirm || !yes.length) return result;
    if (needsEmail && !(process.env.SMTP_HOST && process.env.SMTP_USER)) throw new BadRequestException('El correo saliente no está configurado (Configuración → Integraciones).');
    const now = new Date().toISOString();
    for (const l of yes) {
      const before = [...(l.seq?.past ?? []), ...(l.seq?.sent ?? [])].slice(-40);
      const state: SeqState = { enrolled_at: now, step: 0, last_sent_at: null, sent: [], skipped: [], ...(before.length ? { past: before } : {}) };
      const upd = this.sb.from('prospect_leads').update({
        seq_id: c.id, seq_state: 'activo', seq_next_at: now, seq_last_sent_at: null, seq_token: l.seq_token || randomBytes(16).toString('hex'), seq: state, updated_at: now,
        history: [...(l.history ?? []), { at: now, type: 'secuencia', note: `Entra en la campaña de correo «${c.name}»`, by: author }].slice(-50),
      });
      // Solo si sigue como estaba: dos pulsaciones a la vez no lo meten dos veces.
      await (l.seq_state ? upd.eq('id', l.id).eq('seq_state', l.seq_state) : upd.eq('id', l.id).is('seq_state', null));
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
      const key = String(l.seq_id ?? '');
      if (!camps.has(key)) {
        const { data: c } = key ? await this.sb.from('prospect_sequences').select('id, name, definition').eq('id', key).maybeSingle() : { data: null };
        if (!c) camps.set(key, null);
        else {
          const { count } = await this.sb.from('prospect_leads').select('id', { count: 'exact', head: true }).eq('seq_id', key).gte('seq_last_sent_at', dayStart(now, TZ()).toISOString());
          camps.set(key, { name: c.name, seq: this.seqOf(c as any), sentToday: count ?? 0 });
        }
      }
      const camp = camps.get(key);
      if (!camp) { await this.finish(l, 'parado', 'La campaña ya no existe'); continue; }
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
      st.sent.push({
        step_id: act.step.id, channel: act.step.channel, at, to: res.to, ...(res.messageId ? { message_id: res.messageId } : {}),
        ...(act.step.channel === 'email'
          ? { subject: fillVars(act.step.subject, l).slice(0, 300), body: fillVars(act.step.body, l).replace(/\{\{\s*enlace\s*\}\}/gi, camp.seq.link_text ? `[${camp.seq.link_text}]` : '').slice(0, 4000) }
          : { subject: `Plantilla de WhatsApp ${act.step.template}` }),
      });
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
    // Por WhatsApp no se avisa aquí: a los pocos minutos sale el informe de la conversación con el agente (`waReports`).
    if (via === 'email') await this.notify(l.tenant_id, 'reply', l.name, 'Ha contestado a tu correo. La secuencia se ha parado para ese negocio. Tienes su respuesta en «Correos».');
  }

  /**
   * Cada minuto: informes pendientes de conversaciones de WhatsApp con negocios de Prospección. El primero sale a
   * los pocos minutos del primer mensaje (para decidir si se coge la conversación) y el resumen cuando se calma.
   */
  @Cron('20 * * * * *')
  async waReports(): Promise<void> {
    if (this.reporting || !(await this.isReady())) return;
    this.reporting = true;
    try {
      const { data: leads } = await this.sb.from('prospect_leads').select('id, tenant_id, name, category, city, phone, website, emails, seq')
        .lte('seq->wa_report->>due_at', new Date().toISOString()).limit(20);
      for (const l of leads ?? []) await this.waReport(l).catch((e: any) => this.logger.warn(`informe de WhatsApp (${l.name}): ${e.message}`));
    } catch (e: any) { this.logger.warn(`informes de WhatsApp: ${e.message}`); }
    finally { this.reporting = false; }
  }
  private reporting = false;

  private async waReport(l: any): Promise<void> {
    const st = (l.seq ?? {}) as SeqState, r = st.wa_report;
    if (!r?.due_at) return;
    const { data: conv } = await this.sb.from('whatsapp_conversations').select('*').eq('id', r.conv_id).eq('tenant_id', l.tenant_id).maybeSingle();
    const since = new Date(Date.now() - 24 * 3_600_000).toISOString();
    const { data: rows } = conv ? await this.sb.from('whatsapp_messages').select('direction, content, created_at').eq('conversation_id', conv.id).gte('created_at', since).order('created_at', { ascending: false }).limit(60) : { data: [] as any[] };
    const msgs = [...(rows ?? [])].reverse();
    // El resumen solo sale si ha habido algo nuevo desde el primer informe.
    const send = !!conv && msgs.length > 0 && !(r.kind === 'resumen' && msgs.length === (r.reported_msgs ?? 0));
    // Primero se anota (si el correo fallara no se repite cada minuto).
    await this.sb.from('prospect_leads').update({ seq: { ...st, wa_report: afterWaReport(r, msgs.length, send, Date.now()) } }).eq('id', l.id);
    if (!send) return;
    const { data: t } = await this.sb.from('tenants').select('email, primary_color').eq('id', l.tenant_id).maybeSingle();
    const to = process.env.LEAD_NOTIFY_EMAIL || t?.email;
    if (!to) return;
    const cd = (conv.contact_data ?? {}) as Record<string, any>;
    const { data: appts } = await this.sb.from('appointments').select('starts_at, status').eq('conversation_id', conv.id).in('status', ['confirmed', 'pending_confirmation']).gt('starts_at', new Date().toISOString()).limit(3);
    const when = (iso: string) => new Intl.DateTimeFormat('es-ES', { timeZone: TZ(), weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
    const lastEmail = [...(st.sent ?? [])].reverse().find(x => x.channel === 'email');
    await this.notifications.sendProspectChatEmail({
      to, primaryColor: t?.primary_color, kind: r.kind, business: l.name,
      url: `${this.base()}/whatsapp?conv=${conv.id}`,
      agent: cd._blocked ? 'bloqueado' : conv.ai_agent_enabled && !conv.ai_autoreply_disabled ? 'activo' : 'apagado',
      agentReplies: msgs.filter(m => m.direction === 'outbound').length,
      contact: { name: String(cd.name ?? conv.contact_name ?? conv.name ?? ''), phone: String(conv.phone ?? ''), email: String(cd.email ?? ''), otherPhone: !!l.phone && !String(conv.phone ?? '').replace(/\D/g, '').endsWith(String(l.phone).replace(/\D/g, '').slice(-9)) },
      lead: { category: l.category ?? '', city: l.city ?? '', phone: l.phone ?? '', website: l.website ?? '', lastSubject: lastEmail?.subject ?? '', lastSentAt: lastEmail?.at ?? '' },
      known: { need: cd.need ?? '', tools: cd.tools ?? '', volume: cd.volume ?? '', urgency: cd.urgency ?? '', budget: cd.budget ?? '', notes: cd.notes ?? '' },
      appointments: (appts ?? []).map((a: any) => `${when(a.starts_at)} (${a.status === 'confirmed' ? 'confirmada' : 'pendiente de confirmar'})`),
      messages: msgs.slice(-40).map(m => ({ mine: m.direction !== 'inbound', text: String(m.content ?? '').slice(0, 900), at: m.created_at })),
      tz: TZ(),
    });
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

  private async onWhatsapp(tenantId: string, phone: unknown, text?: string, mark?: unknown, convId?: string) {
    if (!this.ready) return;
    const cols = 'id, tenant_id, name, seq_state, seq, seq_token, history';
    const p = phoneE164(phone) || phoneE164(`+${String(phone ?? '').replace(/\D/g, '')}`);
    const leads: any[] = [];
    if (p) leads.push(...((await this.sb.from('prospect_leads').select(cols).eq('tenant_id', tenantId).eq('phone_e164', p).not('seq_state', 'is', null).limit(3)).data ?? []));
    // Escribe desde otro teléfono, pero llegó por el botón de su correo: la señal del botón dice qué negocio es.
    if (/^[0-9a-f]{32}$/.test(String(mark ?? ''))) {
      const { data: l } = await this.sb.from('prospect_leads').select(cols).eq('tenant_id', tenantId).eq('seq_token', String(mark)).maybeSingle();
      if (l && !leads.some(x => x.id === l.id)) leads.push(l);
    }
    // Si pide por WhatsApp que no le escribamos más, es una baja igual que la del enlace del correo.
    const stop = asksToStop(text);
    for (const l of leads) {
      if (!(l.seq?.sent ?? []).length) continue;
      if (stop && l.seq_token) await this.unsubscribe(l.seq_token, 'Ha pedido por WhatsApp que no le escribamos más');
      else await this.markReplied(l, 'whatsapp', new Date().toISOString());
      // Informe de la conversación con el agente: se programa aquí y lo envía `waReports` (se relee la ficha: markReplied la acaba de tocar).
      if (convId) {
        const { data: fresh } = await this.sb.from('prospect_leads').select('seq').eq('id', l.id).maybeSingle();
        const st: SeqState = (fresh?.seq ?? l.seq ?? {}) as SeqState;
        await this.sb.from('prospect_leads').update({ seq: { ...st, wa_report: scheduleWaReport(st.wa_report, convId, Date.now()) } }).eq('id', l.id);
      }
    }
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
    const { data: c } = l.seq_id ? await this.sb.from('prospect_sequences').select('definition').eq('id', l.seq_id).maybeSingle() : { data: null };
    const link = String((c?.definition as any)?.link ?? '');
    if (!/^https:\/\//i.test(link)) return null;
    if (!isAutomatedHit(ua, this.msSinceSend(l), 'click')) {
      const st: SeqState = l.seq ?? {}, first = !st.clicked_at, now = new Date().toISOString();
      await this.sb.from('prospect_leads').update({
        seq: { ...st, clicked_at: st.clicked_at ?? now, clicks: (st.clicks ?? 0) + 1 },
        ...(first ? { history: [...(l.history ?? []), { at: now, type: 'secuencia', note: 'Ha pulsado el enlace del correo', by: 'secuencia' }].slice(-50) } : {}),
      }).eq('id', l.id);
      // Si el botón lleva a WhatsApp no se avisa del clic: lo que importa es si escribe, y de eso llega el informe.
      if (first && !isWhatsappLink(link, this.base())) await this.notify(l.tenant_id, 'click', l.name, 'Ha abierto el enlace que le enviaste. Es buen momento para llamar o pasar a verle.');
    }
    return withProspectMark(link, l.seq_token, this.base());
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
  async unsubscribe(token: string, note = 'Se ha dado de baja desde el correo'): Promise<boolean> {
    const l = await this.byToken(token);
    if (!l) return false;
    if (l.seq?.stopped_reason === 'baja') return true;
    const now = new Date().toISOString();
    await this.sb.from('prospect_leads').update({
      seq_state: 'parado', seq_next_at: null, seq: { ...(l.seq ?? {}), stopped_reason: 'baja' }, stage: 'no_interesado', updated_at: now,
      history: [...(l.history ?? []), { at: now, type: 'no_interesado', note, by: 'secuencia' }].slice(-50),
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
