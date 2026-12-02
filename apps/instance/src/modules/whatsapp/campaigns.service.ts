import { Injectable, Inject, Logger, OnModuleInit, BadRequestException, NotFoundException } from '@nestjs/common';
import { publicStorageUrl } from '../../common/public-url';
import { LicenseService } from '../license/license.service';
import { Cron } from '@nestjs/schedule';
import { SupabaseClient } from '@supabase/supabase-js';
import { randomBytes, createHash } from 'crypto';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { WhatsappInboxService } from './whatsapp-inbox.service';
import { SystemeMcpService } from '../systeme/systeme-mcp.service';

/** Texto sin mayúsculas, acentos ni signos, para comparar una palabra clave con lo que escribe la persona. */
export const foldText = (v: unknown) => String(v ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export type MediaType = '' | 'image' | 'video' | 'audio' | 'document';
/** Cuándo sale un paso. */
export interface StepWhen {
  /** `delay`: X minutos después del paso anterior (o de la entrada). `day`: el día N desde la entrada, a una hora. `date`: un día y hora concretos. */
  mode: 'delay' | 'day' | 'date';
  minutes?: number;
  day?: number;
  time?: string;   // HH:MM (hora local del negocio)
  date?: string;   // YYYY-MM-DD
}
/** Plantilla de WhatsApp que el programa crea solo a partir del contenido del paso. */
export interface StepTemplate { name: string; hash: string; status: string; reason?: string; checked_at?: string; }
export interface CampaignStep {
  id: string;
  when: StepWhen;
  /** Texto del mensaje. Admite enlaces y {{nombre}}. */
  text: string;
  media_type: MediaType;
  media_url: string;
  /** Botones de respuesta rápida, hasta 3 (opcionales; en un audio hace falta al menos uno: al pulsarlo llega el audio). */
  buttons: string[];
  /** Etiqueta que se pone en Systeme.io cuando la persona recibe este envío (opcional). */
  tag?: string;
  tpl?: StepTemplate;
}

const TZ = () => process.env.BUSINESS_TZ || 'Europe/Madrid';
const clean = (v: any, max: number) => String(v ?? '').trim().slice(0, max);

/** Día (YYYY-MM-DD) que es en la zona del negocio en un instante dado. */
export function localDate(ms: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}
/** Instante (ms) que corresponde a un día y una hora de la zona del negocio. */
export function localToUtc(date: string, time: string): number {
  const guess = Date.parse(`${date}T${/^\d\d:\d\d$/.test(time) ? time : '09:00'}:00Z`);
  const offset = (ms: number) => {
    const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ(), hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms));
    const g = (t: string) => Number(p.find(x => x.type === t)!.value);
    return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute')) - ms;
  };
  return guess - offset(guess - offset(guess));
}
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/**
 * Cuándo toca un paso para un contacto. `null` = el paso ya no se envía (su fecha concreta pasó antes de que entrara).
 * Un paso «día N a tal hora» cuya hora ya pasó sale enseguida, para no dejar a nadie sin el primer mensaje.
 */
export function stepDueAt(step: CampaignStep, enrolledAt: number, now: number): number | null {
  const w = step.when;
  if (w.mode === 'date') {
    const at = localToUtc(w.date ?? '', w.time ?? '09:00');
    return Number.isFinite(at) && at > now - 3600000 ? Math.max(at, now) : null;
  }
  if (w.mode === 'day') return Math.max(localToUtc(addDays(localDate(enrolledAt), w.day ?? 0), w.time ?? '09:00'), now);
  return now + (w.minutes ?? 0) * 60000;
}

/** Teléfono en formato internacional. Un móvil español de 9 cifras se completa con +34. */
export function normalizePhone(raw: any): string {
  let p = String(raw ?? '').replace(/[^\d+]/g, '');
  if (p.startsWith('00')) p = '+' + p.slice(2);
  if (/^[6789]\d{8}$/.test(p)) p = '+34' + p;
  if (/^\d{10,15}$/.test(p)) p = '+' + p;
  return /^\+\d{9,15}$/.test(p) ? p : '';
}

/** Saca nombre, correo y teléfono de un aviso de Systeme.io (o de un JSON sencillo), venga con la forma que venga. */
export function parseLead(body: any): { name: string; email: string; phone: string; fields: Record<string, string>; tags: string[] } {
  const c = body?.data?.contact ?? body?.contact ?? body?.data ?? body?.lead ?? body ?? {};
  const fields: Record<string, string> = {};
  for (const f of (Array.isArray(c.fields) ? c.fields : [])) if (f?.slug) fields[String(f.slug)] = String(f.value ?? '');
  if (c.fields && !Array.isArray(c.fields) && typeof c.fields === 'object') Object.assign(fields, c.fields);
  const pick = (...keys: string[]) => keys.map(k => fields[k] ?? c[k]).find(v => v !== undefined && v !== null && String(v).trim() !== '') ?? '';
  const name = [pick('first_name', 'firstName', 'name', 'nombre'), pick('surname', 'last_name', 'lastName')].filter(Boolean).join(' ');
  // Todos los campos de texto que traiga el contacto quedan disponibles como variables {{campo}}.
  const all: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...c, ...fields })) {
    if (v === null || v === undefined || typeof v === 'object') continue;
    const key = String(k).toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 40);
    if (key && String(v).trim()) all[key] = clean(v, 300);
  }
  const tags = (Array.isArray(c.tags) ? c.tags : []).map((t: any) => clean(t?.name ?? t, 60)).filter(Boolean).slice(0, 40);
  return { name: clean(name, 120), email: clean(pick('email'), 200).toLowerCase(), phone: normalizePhone(pick('phone_number', 'phone', 'phoneNumber', 'telefono', 'whatsapp', 'mobile')), fields: all, tags };
}

export function normalizeSteps(raw: any, previous: CampaignStep[] = []): CampaignStep[] {
  return (Array.isArray(raw) ? raw : []).slice(0, 40).map((s: any) => {
    const mode = ['delay', 'day', 'date'].includes(s?.when?.mode) ? s.when.mode : 'delay';
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(s?.when?.time ?? '') ? s.when.time : '09:00';
    const media_type: MediaType = ['image', 'video', 'audio', 'document'].includes(s?.media_type) ? s.media_type : '';
    const id = clean(s?.id, 12).replace(/[^a-z0-9]/gi, '').toLowerCase() || randomBytes(3).toString('hex');
    return {
      id,
      when: mode === 'delay' ? { mode, minutes: Math.max(0, Math.min(60 * 24 * 90, Math.round(Number(s?.when?.minutes) || 0))) }
        : mode === 'day' ? { mode, day: Math.max(0, Math.min(365, Math.round(Number(s?.when?.day) || 0))), time }
        : { mode, date: /^\d{4}-\d\d-\d\d$/.test(s?.when?.date ?? '') ? s.when.date : '', time },
      text: String(s?.text ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1000),
      media_type, media_url: media_type ? clean(s?.media_url, 1000) : '',
      // `button` (uno solo) es el formato anterior: se convierte.
      buttons: (Array.isArray(s?.buttons) ? s.buttons : (s?.button ? [s.button] : [])).map((b: any) => clean(b, 25)).filter(Boolean).slice(0, 3),
      tag: clean(s?.tag, 60),
      // La plantilla la gestiona el programa: lo que llegue de pantalla no cuenta.
      tpl: previous.find(p => p.id === id)?.tpl,
    } as CampaignStep;
  });
}

const VAR = /\{\{\s*([a-z0-9_]+)\s*\}\}/gi;
/** Variables {{campo}} que usa un texto, sin repetir y en orden de aparición. */
export function textVars(text: string): string[] {
  return [...new Set([...String(text ?? '').matchAll(VAR)].map(m => m[1].toLowerCase()))];
}
/** Valor de una variable para un contacto: nombre de pila, nombre completo, correo, teléfono o cualquier campo de Systeme.io. */
export function varValue(key: string, row: { name?: string | null; email?: string | null; phone?: string | null; fields?: Record<string, string> | null }): string {
  const f = row.fields ?? {};
  if (key === 'nombre') return String(row.name || f.first_name || '').trim().split(/\s+/)[0] ?? '';
  if (key === 'nombre_completo') return String(row.name ?? '').trim();
  if (key === 'email') return String(row.email ?? f.email ?? '');
  if (key === 'telefono') return String(row.phone ?? '');
  return String(f[key] ?? '');
}

/** Huella del contenido que va en la plantilla: si cambia, hace falta una plantilla nueva. */
export function stepHash(s: CampaignStep): string {
  return createHash('sha1').update(JSON.stringify([s.text, s.media_type === 'audio' ? '' : s.media_type, s.buttons])).digest('hex').slice(0, 8);
}

/** Problemas que impedirían que la campaña funcione; vacío = lista para activar. */
export function stepProblems(steps: CampaignStep[]): string[] {
  const out: string[] = [];
  if (!steps.length) out.push('La campaña no tiene ningún envío.');
  steps.forEach((s, i) => {
    const n = `Envío ${i + 1}`;
    if (!s.text) out.push(`${n}: falta el texto (WhatsApp lo exige para poder enviarlo como plantilla).`);
    if (/^\{\{[^}]+\}\}|\{\{[^}]+\}\}$/.test(s.text)) out.push(`${n}: el texto no puede empezar ni terminar con una variable (norma de WhatsApp); añade una palabra antes y después.`);
    if (s.media_type === 'image' && s.media_url && !/\.(jpe?g|png)(\?|$)/i.test(s.media_url)) out.push(`${n}: la imagen tiene que ser JPG o PNG.`);
    if (s.media_type === 'video' && s.media_url && !/\.mp4(\?|$)/i.test(s.media_url)) out.push(`${n}: el vídeo tiene que ser MP4.`);
    if (s.media_type && !/^https:\/\//.test(s.media_url)) out.push(`${n}: falta subir el archivo.`);
    if (new Set(s.buttons.map(b => b.toLowerCase())).size !== s.buttons.length) out.push(`${n}: hay dos botones con el mismo texto.`);
    if (s.media_type === 'audio' && !s.buttons.length) out.push(`${n}: un audio necesita un botón (por ejemplo «Escuchar audio»): WhatsApp no deja enviar audio a quien lleva más de 24 h sin escribir, así que le llega al pulsarlo.`);
    if (s.when.mode === 'date' && !s.when.date) out.push(`${n}: falta la fecha.`);
    if (s.tpl?.status === 'ERROR') out.push(`${n}: no se ha podido crear su plantilla en WhatsApp (${String(s.tpl.reason ?? '').replace(/"/g, '')}). Corrígelo y guarda de nuevo.`);
  });
  return out;
}

@Injectable()
export class CampaignsService implements OnModuleInit {
  private readonly logger = new Logger(CampaignsService.name);
  private ready: boolean | null = null;

  constructor(@Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient, private readonly inbox: WhatsappInboxService, private readonly systeme: SystemeMcpService) {}

  onModuleInit() {
    this.inbox.inboundHooks.push(e => this.onInbound(e));
  }

  /** ¿Existen las tablas de campañas? (migración 032) */
  async hasTables(): Promise<boolean> {
    if (this.ready) return true;
    const { error } = await this.sb.from('wa_campaigns').select('id').limit(1);
    this.ready = !error;
    return this.ready;
  }

  /* ── Gestión ───────────────────────────────────────────── */
  async list(tenantId: string) {
    if (!(await this.hasTables())) return { ready: false, campaigns: [] };
    const { data } = await this.sb.from('wa_campaigns').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false });
    const { data: rows } = await this.sb.from('wa_campaign_contacts').select('campaign_id, status, step, replied_at, clicked_at, source, fields').eq('tenant_id', tenantId);
    const base = (process.env.APP_URL ?? '').replace(/\/$/, '');
    const number = String((this.inbox as any).links?.number ?? '');
    return {
      ready: true,
      wa_number: number,
      campaigns: ((data ?? []) as any[]).map(c => {
        const mine = ((rows ?? []) as any[]).filter(r => r.campaign_id === c.id);
        const count = (st: string) => mine.filter(r => r.status === st).length;
        const funnel = (c.steps ?? []).map((_s: any, i: number) => mine.filter(r => r.step > i || (r.step === i && r.status === 'waiting')).length);
        return { ...c, webhook_url: `${base}/webhooks/campaign/${c.hook_key}`, stop_url: `${base}/webhooks/campaign/${c.hook_key}/stop`, problems: stepProblems(c.steps ?? []), funnel,
          keyword_url: c.entry?.keyword && number ? `https://wa.me/${number}?text=${encodeURIComponent(c.entry.keyword)}` : '',
          in_systeme: mine.filter(r => r.source === 'webhook' || r.fields?._systeme_at).length, replied: mine.filter(r => r.replied_at).length, clicked: mine.filter(r => r.clicked_at).length,
          counts: { total: mine.length, active: count('active'), waiting: count('waiting'), done: count('done'), stopped: count('stopped'), failed: count('failed') } };
      }),
    };
  }

  private payload(dto: any, previous: CampaignStep[] = []) {
    const out: any = { updated_at: new Date().toISOString() };
    if (dto.name !== undefined) { out.name = clean(dto.name, 120); if (!out.name) throw new BadRequestException('Ponle un nombre a la campaña.'); }
    if (dto.steps !== undefined) out.steps = normalizeSteps(dto.steps, previous);
    if (dto.entry !== undefined) out.entry = { webhook: dto.entry?.webhook !== false, direct: !!dto.entry?.direct, link_slug: clean(dto.entry?.link_slug, 60), keyword: clean(dto.entry?.keyword, 40) };
    if (dto.tags !== undefined) out.tags = { enter: clean(dto.tags?.enter, 60), reply: clean(dto.tags?.reply, 60), button: clean(dto.tags?.button, 60), done: clean(dto.tags?.done, 60) };
    if (dto.stop_on_reply !== undefined) out.stop_on_reply = !!dto.stop_on_reply;
    if (dto.agent_replies !== undefined) out.agent_replies = !!dto.agent_replies;
    if (dto.status !== undefined) { if (!['draft', 'active', 'paused'].includes(dto.status)) throw new BadRequestException('Estado no válido.'); out.status = dto.status; }
    return out;
  }

  async create(tenantId: string, dto: any) {
    if (!(await this.hasTables())) throw new BadRequestException('Falta crear las tablas de campañas en la base de datos (migración 032).');
    const p = this.payload({ steps: [], entry: { webhook: false }, ...dto, status: 'draft' });
    const { data, error } = await this.sb.from('wa_campaigns').insert({ ...p, tenant_id: tenantId, hook_key: randomBytes(18).toString('hex') }).select('*').single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async update(tenantId: string, id: string, dto: any) {
    const { data: cur } = await this.sb.from('wa_campaigns').select('*').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
    if (!cur) throw new NotFoundException('Campaña no encontrada');
    const p = this.payload(dto, (cur as any).steps ?? []);
    if (p.entry?.keyword) {
      if (foldText(p.entry.keyword).length < 3) throw new BadRequestException('La palabra clave tiene que tener al menos 3 letras o números.');
      const { data: others } = await this.sb.from('wa_campaigns').select('name, entry').eq('tenant_id', tenantId).neq('id', id);
      const clash = ((others ?? []) as any[]).find(o => o.entry?.keyword && foldText(o.entry.keyword) === foldText(p.entry.keyword));
      if (clash) throw new BadRequestException(`La palabra clave «${p.entry.keyword}» ya la usa la campaña «${clash.name}». Pon otra distinta.`);
    }
    if (p.steps) p.steps = await this.syncTemplates(id, p.steps);
    if ((p.status ?? (cur as any).status) === 'active') {
      const problems = stepProblems(p.steps ?? (cur as any).steps ?? []);
      if (problems.length) throw new BadRequestException(`No se puede activar todavía. ${problems.join(' ')}`);
    }
    const { data, error } = await this.sb.from('wa_campaigns').update(p).eq('id', id).eq('tenant_id', tenantId).select('*').single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async remove(tenantId: string, id: string) {
    await this.sb.from('wa_campaigns').delete().eq('id', id).eq('tenant_id', tenantId);
    return { ok: true };
  }

  async contacts(tenantId: string, campaignId: string) {
    const { data } = await this.sb.from('wa_campaign_contacts').select('*').eq('tenant_id', tenantId).eq('campaign_id', campaignId)
      .order('created_at', { ascending: false }).limit(300);
    return data ?? [];
  }

  async stopContact(tenantId: string, contactId: string) {
    await this.sb.from('wa_campaign_contacts').update({ status: 'stopped', last_error: 'Detenido a mano', updated_at: new Date().toISOString() })
      .eq('id', contactId).eq('tenant_id', tenantId);
    return { ok: true };
  }

  /** Archivo de un paso (audio, vídeo, imagen o documento): se guarda en el almacén público `wa-media`. */
  async uploadMedia(tenantId: string, filename: string, mime: string, body: Buffer) {
    if (!body?.length) throw new BadRequestException('El archivo está vacío.');
    if (body.length > 16 * 1024 * 1024) throw new BadRequestException('El archivo pesa más de 16 MB, que es el máximo que admite WhatsApp.');
    if (!/^(audio|video|image)\/|^application\/pdf$/.test(mime)) throw new BadRequestException('Solo se admiten audio, vídeo, imagen o PDF.');
    await this.sb.storage.createBucket('wa-media', { public: true }).catch(() => undefined);
    const ext = (filename.match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? 'bin').toLowerCase();
    const path = `${tenantId}/${Date.now()}-${randomBytes(4).toString('hex')}.${ext}`;
    const { error } = await this.sb.storage.from('wa-media').upload(path, body, { contentType: mime, upsert: false });
    if (error) throw new BadRequestException(`No se ha podido guardar el archivo: ${error.message}`);
    return { url: publicStorageUrl(this.sb.storage.from('wa-media').getPublicUrl(path).data.publicUrl), mime, size: body.length, name: filename };
  }

  /* ── Entrada en una campaña ────────────────────────────── */
  /** Aviso de Systeme.io (u otro formulario): apunta a la persona en la campaña de esa dirección. */
  async enrollByHook(hookKey: string, body: any): Promise<{ ok: boolean; reason?: string }> {
    if (!(await this.hasTables())) return { ok: false, reason: 'not_ready' };
    const { data: camp } = await this.sb.from('wa_campaigns').select('*').eq('hook_key', hookKey).maybeSingle();
    if (!camp) return { ok: false, reason: 'unknown' };
    const lead = parseLead(body);
    // Con el disparador de Systeme.io apagado no entra nadie nuevo, pero sí se completan los datos de quien ya está.
    if ((camp as any).entry?.webhook === false) return lead.phone ? this.enroll(camp, { ...lead, source: 'webhook' }, undefined, true) : { ok: false, reason: 'trigger_off' };
    if (!lead.phone) { this.logger.warn(`Campaña «${(camp as any).name}»: aviso sin teléfono válido (${lead.email || 'sin correo'})`); return { ok: false, reason: 'no_phone' }; }
    return this.enroll(camp, { ...lead, source: 'webhook' });
  }

  /** Aviso de Systeme.io para SACAR a alguien de la campaña (por ejemplo, cuando ya ha comprado). */
  async stopByHook(hookKey: string, body: any): Promise<{ ok: boolean; reason?: string }> {
    if (!(await this.hasTables())) return { ok: false, reason: 'not_ready' };
    const { data: camp } = await this.sb.from('wa_campaigns').select('id, name').eq('hook_key', hookKey).maybeSingle();
    if (!camp) return { ok: false, reason: 'unknown' };
    const lead = parseLead(body);
    if (!lead.phone && !lead.email) return { ok: false, reason: 'no_contact' };
    let q = this.sb.from('wa_campaign_contacts').update({ status: 'stopped', last_error: 'Sacado desde Systeme.io', next_at: null, updated_at: new Date().toISOString() }).eq('campaign_id', (camp as any).id).in('status', ['active', 'waiting']);
    q = lead.phone ? q.eq('phone', lead.phone) : q.eq('email', lead.email);
    const { data } = await q.select('id');
    this.logger.log(`Campaña «${(camp as any).name}»: ${data?.length ?? 0} contacto(s) sacado(s) por aviso (${lead.phone || lead.email})`);
    return { ok: true };
  }

  async enrollManual(tenantId: string, campaignId: string, dto: any) {
    const { data: camp } = await this.sb.from('wa_campaigns').select('*').eq('id', campaignId).eq('tenant_id', tenantId).maybeSingle();
    if (!camp) throw new NotFoundException('Campaña no encontrada');
    const phone = normalizePhone(dto?.phone);
    if (!phone) throw new BadRequestException('El teléfono no es válido. Escríbelo con prefijo, por ejemplo +34600111222.');
    return this.enroll(camp, { phone, name: clean(dto?.name, 120), email: clean(dto?.email, 200), source: 'manual' });
  }

  private async enroll(camp: any, lead: { phone: string; name: string; email: string; source: string; fields?: Record<string, string> }, convArg?: any, onlyMerge = false): Promise<{ ok: boolean; reason?: string }> {
    const { data: prev } = await this.sb.from('wa_campaign_contacts').select('*').eq('campaign_id', camp.id).eq('phone', lead.phone).maybeSingle();
    if (prev) {
      // Ya estaba (p. ej. entró por palabra clave) y ahora llega su registro de Systeme.io: se completan sus datos.
      if (lead.source !== 'webhook') return { ok: false, reason: 'already' };
      const row = prev as any;
      const patch: any = { fields: { ...(row.fields ?? {}), ...(lead.fields ?? {}), _systeme_at: row.fields?._systeme_at ?? new Date().toISOString() }, updated_at: new Date().toISOString() };
      if (lead.email && !row.email) patch.email = lead.email;
      if (lead.name && !row.name) patch.name = lead.name;
      await this.sb.from('wa_campaign_contacts').update(patch).eq('id', row.id);
      if (row.conversation_id && (patch.email || patch.name)) {
        const { data: conv } = await this.sb.from('whatsapp_conversations').select('contact_data').eq('id', row.conversation_id).maybeSingle();
        const cd = { ...((conv as any)?.contact_data ?? {}) };
        if (patch.email && !cd.email) cd.email = patch.email;
        if (patch.name && !cd.name) cd.name = patch.name;
        await this.sb.from('whatsapp_conversations').update({ contact_data: cd }).eq('id', row.conversation_id).then(() => undefined, () => undefined);
      }
      this.logger.log(`Campaña «${camp.name}»: ${lead.phone} ya estaba; datos completados desde Systeme.io`);
      if (patch.email) this.tag({ ...row, ...patch }, camp.tags?.enter);
      return { ok: true, reason: 'updated' };
    }
    if (onlyMerge) return { ok: false, reason: 'trigger_off' };
    if (camp.status !== 'active') return { ok: false, reason: 'inactive' };
    const conv = convArg ?? await this.inbox.getOrCreateConversation(camp.tenant_id, lead.phone);
    // Lo que sabemos de la persona pasa a la ficha del contacto, sin pisar lo que ya hubiera.
    const cd = { ...(conv.contact_data ?? {}) };
    if (lead.name && !cd.name) cd.name = lead.name;
    if (lead.email && !cd.email) cd.email = lead.email;
    cd.campaign = camp.name;
    await this.sb.from('whatsapp_conversations').update({ contact_data: cd }).eq('id', conv.id).then(() => undefined, () => undefined);
    const start = this.nextFrom(camp.steps ?? [], 0, Date.now(), Date.now());
    const { error } = await this.sb.from('wa_campaign_contacts').insert({
      tenant_id: camp.tenant_id, campaign_id: camp.id, conversation_id: conv.id, phone: lead.phone, name: lead.name || null, email: lead.email || null,
      fields: { ...(lead.fields ?? {}), ...(lead.source === 'webhook' ? { _systeme_at: new Date().toISOString() } : {}) }, source: lead.source, step: start ? start.index : (camp.steps ?? []).length, status: start ? 'active' : 'done', next_at: start ? new Date(start.at).toISOString() : null,
    });
    if (error) { this.logger.error(`enroll: ${error.message}`); return { ok: false, reason: 'error' }; }
    this.logger.log(`Campaña «${camp.name}»: entra ${lead.phone} (${lead.source})`);
    this.tag(lead, camp.tags?.enter);
    return { ok: true };
  }

  /* ── Mensajes entrantes ────────────────────────────────── */
  private async onInbound(e: { tenantId: string; conv: any; text: string; payload?: string; isNewConv: boolean; origin?: { slug: string } | null }): Promise<boolean> {
    if (!(await this.hasTables())) return false;
    const { data: mine } = await this.sb.from('wa_campaign_contacts').select('*, campaign:wa_campaigns(*)')
      .eq('conversation_id', e.conv.id).in('status', ['active', 'waiting']);
    let rows = (mine ?? []) as any[];

    // Palabra clave: el mensaje la contiene (enlace directo con el texto ya escrito, o tecleada a mano).
    if (!/^camp:/.test(e.payload ?? '') && e.text) {
      const { data: camps } = await this.sb.from('wa_campaigns').select('*').eq('tenant_id', e.tenantId).eq('status', 'active');
      const said = ` ${foldText(e.text)} `;
      const match = ((camps ?? []) as any[]).find(c => c.entry?.keyword && foldText(c.entry.keyword) && said.includes(` ${foldText(c.entry.keyword)} `));
      if (match && !rows.some(r => r.campaign_id === match.id)) {
        const r = await this.enroll(match, { phone: e.conv.phone, name: e.conv.contact_data?.name ?? '', email: e.conv.contact_data?.email ?? '', source: 'keyword' }, e.conv);
        if (r.ok) { setTimeout(() => this.run().catch(() => undefined), 1500); return match.agent_replies === false; }
      }
    }

    // Entrada directa: escribe por primera vez (o por el enlace de la campaña) y todavía no está en ninguna.
    if (!rows.length) {
      const { data: camps } = await this.sb.from('wa_campaigns').select('*').eq('tenant_id', e.tenantId).eq('status', 'active');
      const match = ((camps ?? []) as any[]).find(c => c.entry?.link_slug && e.origin?.slug === c.entry.link_slug)
        ?? (e.isNewConv ? ((camps ?? []) as any[]).find(c => c.entry?.direct) : undefined);
      if (match) {
        const r = await this.enroll(match, { phone: e.conv.phone, name: e.conv.contact_data?.name ?? '', email: e.conv.contact_data?.email ?? '', source: 'direct' }, e.conv);
        if (r.ok) setTimeout(() => this.run().catch(() => undefined), 1500);
        return r.ok && match.agent_replies === false;
      }
      return false;
    }

    const isCampaignButton = /^camp:/.test(e.payload ?? '');
    let silenceAgent = isCampaignButton;
    for (const row of rows) {
      const camp = row.campaign;
      if (!camp) continue;
      if (camp.agent_replies === false) silenceAgent = true;
      const mark: any = {};
      if (isCampaignButton && !row.clicked_at) { mark.clicked_at = new Date().toISOString(); this.tag(row, camp.tags?.button); }
      if (!isCampaignButton && !row.replied_at) { mark.replied_at = new Date().toISOString(); this.tag(row, camp.tags?.reply); }
      if (Object.keys(mark).length) await this.sb.from('wa_campaign_contacts').update(mark).eq('id', row.id);
      if (row.status === 'waiting') {
        // Estaba esperando a que escribiera para poder mandarle el contenido: ahora la ventana está abierta.
        await this.sb.from('wa_campaign_contacts').update({ status: 'active', next_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', row.id);
        setTimeout(() => this.run().catch(() => undefined), 800);
      } else if (camp.stop_on_reply && !isCampaignButton) {
        await this.sb.from('wa_campaign_contacts').update({ status: 'stopped', last_error: 'Ha contestado', updated_at: new Date().toISOString() }).eq('id', row.id);
      }
    }
    return silenceAgent;
  }

  /* ── Motor ─────────────────────────────────────────────── */
  private running = false;
  @Cron('20 * * * * *')
  async run(): Promise<void> {
    if (LicenseService.blocked()) return;
    if (this.running || !(await this.hasTables())) return;
    this.running = true;
    try {
      const now = new Date().toISOString();
      const { data: due } = await this.sb.from('wa_campaign_contacts').select('*, campaign:wa_campaigns(*)')
        .eq('status', 'active').lte('next_at', now).order('next_at', { ascending: true }).limit(40);
      for (const row of (due ?? []) as any[]) {
        // Se reserva antes de enviar: si otro proceso lo cogió, este no lo repite.
        const hold = new Date(Date.now() + 10 * 60000).toISOString();
        const { data: got } = await this.sb.from('wa_campaign_contacts').update({ next_at: hold }).eq('id', row.id).eq('next_at', row.next_at).eq('status', 'active').select('id');
        if (!got?.length) continue;
        await this.step(row).catch(async (err: any) => {
          const msg = JSON.stringify(err?.response?.data ?? err?.message ?? String(err)).slice(0, 400);
          const tries = (row.tries ?? 0) + 1;
          this.logger.warn(`Campaña «${row.campaign?.name}» → ${row.phone}, paso ${row.step + 1}: ${msg}`);
          await this.sb.from('wa_campaign_contacts').update(tries >= 3
            ? { status: 'failed', last_error: msg, tries, updated_at: new Date().toISOString() }
            : { tries, last_error: msg, next_at: new Date(Date.now() + tries * 5 * 60000).toISOString(), updated_at: new Date().toISOString() }).eq('id', row.id);
        });
      }
    } finally { this.running = false; }
  }

  private fill(text: string, row: any): string {
    return String(text ?? '').replace(VAR, (_m, k) => varValue(String(k).toLowerCase(), row));
  }

  /** Pone una etiqueta en Systeme.io al contacto (si hay Systeme.io conectado y tenemos su correo). No frena nada si falla. */
  private tag(row: any, tag?: string) {
    if (!tag || !row?.email || !this.systeme?.configured) return;
    this.systeme.pushContact({ name: row.name ?? '', email: row.email, phone: row.phone, tags: [tag], noLeadTag: true })
      .then((r: any) => { if (!r?.ok) this.logger.warn(`Etiqueta «${tag}» para ${row.email}: ${r?.error ?? 'no aplicada'}`); })
      .catch((err: any) => this.logger.warn(`Etiqueta «${tag}»: ${err.message}`));
  }

  /** Siguiente envío que todavía toca a partir de `from` (se saltan los de fecha concreta ya pasada). */
  private nextFrom(steps: CampaignStep[], from: number, enrolledAt: number, now: number): { index: number; at: number } | null {
    for (let i = from; i < steps.length; i++) {
      const at = stepDueAt(steps[i], enrolledAt, now);
      if (at !== null) return { index: i, at };
    }
    return null;
  }

  /** Ejecuta el envío que le toca a un contacto y deja programado el siguiente. */
  private async step(row: any): Promise<void> {
    const camp = row.campaign;
    const steps: CampaignStep[] = camp?.steps ?? [];
    const upd = (p: any) => this.sb.from('wa_campaign_contacts').update({ ...p, updated_at: new Date().toISOString() }).eq('id', row.id);
    if (!camp || camp.status !== 'active') { await upd({ next_at: new Date(Date.now() + 15 * 60000).toISOString() }); return; }
    const s = steps[row.step];
    if (!s) { await upd({ status: 'done', next_at: null }); return; }
    if (!row.conversation_id) { await upd({ status: 'failed', last_error: 'La conversación ya no existe' }); return; }
    const log = (what: string) => [...(row.log ?? []), { step: row.step + 1, what, at: new Date().toISOString() }].slice(-40);
    const text = this.fill(s.text, row);
    // `resume` = venía de pulsar el botón o contestar: lo que estaba esperando (el audio) sale ya.
    const open = await this.inbox.windowOpen(row.conversation_id);

    let done = '';
    if (open) {
      // Ha escrito en las últimas 24 h: se le manda el contenido tal cual, sin plantilla.
      if (!s.media_type) await this.inbox.sendText(row.tenant_id, row.conversation_id, text);
      else if (s.media_type === 'audio') {
        await this.inbox.sendMedia(row.tenant_id, row.conversation_id, 'audio', s.media_url);
        if (text && !row.log?.some((l: any) => l.step === row.step + 1 && /plantilla/.test(l.what))) await this.inbox.sendText(row.tenant_id, row.conversation_id, text);
      } else await this.inbox.sendMedia(row.tenant_id, row.conversation_id, s.media_type, s.media_url, text || undefined);
      done = s.media_type || 'texto';
    } else {
      // Más de 24 h sin escribir: WhatsApp solo deja enviar la plantilla, y tiene que estar aprobada.
      if (s.tpl?.status !== 'APPROVED') {
        await upd({ next_at: new Date(Date.now() + 20 * 60000).toISOString(), last_error: s.tpl?.status === 'REJECTED' ? `WhatsApp ha rechazado la plantilla de este envío${s.tpl.reason ? `: ${s.tpl.reason}` : ''}` : 'La plantilla de este envío todavía no está aprobada por WhatsApp' });
        return;
      }
      await this.inbox.sendTemplateFull(row.tenant_id, row.conversation_id, s.tpl.name, {
        params: textVars(s.text).map(v => varValue(v, row).replace(/\s+/g, ' ').trim().slice(0, 300) || '-'),
        header: s.media_type && s.media_type !== 'audio' ? { type: s.media_type, link: s.media_url } : undefined,
        payloads: s.buttons.map((_b, i) => `camp:${row.id}:${i}`),
      });
      if (s.media_type === 'audio') {
        // El audio no cabe en una plantilla: le llega cuando pulse el botón (eso abre la ventana).
        await upd({ status: 'waiting', next_at: null, tries: 0, last_error: null, log: log(`plantilla ${s.tpl.name}; el audio sale cuando pulse el botón`) });
        this.tag(row, s.tag);
        return;
      }
      done = `plantilla ${s.tpl.name}`;
    }
    this.tag(row, s.tag);
    const next = this.nextFrom(steps, row.step + 1, Date.parse(row.created_at), Date.now());
    if (!next) this.tag(row, camp.tags?.done);
    await upd(next
      ? { step: next.index, status: 'active', tries: 0, last_error: null, next_at: new Date(next.at).toISOString(), log: log(done) }
      : { step: steps.length, status: 'done', tries: 0, last_error: null, next_at: null, log: log(done) });
  }

  /* ── Plantillas automáticas ────────────────────────────── */
  /** Componentes de la plantilla de WhatsApp que corresponde a un envío. */
  static templateComponents(s: CampaignStep): any[] {
    const vars = textVars(s.text);
    const sample: Record<string, string> = { nombre: 'Laura', nombre_completo: 'Laura Peña', email: 'laura@example.com', telefono: '+34600111222' };
    const body: any = { type: 'BODY', text: s.text.replace(VAR, (_m, k) => `{{${vars.indexOf(String(k).toLowerCase()) + 1}}}`) };
    if (vars.length) body.example = { body_text: [vars.map(v => sample[v] ?? 'ejemplo')] };
    const out: any[] = [];
    if (s.media_type && s.media_type !== 'audio') out.push({ type: 'HEADER', format: s.media_type.toUpperCase(), example: { header_url: [s.media_url] } });
    out.push(body);
    if (s.buttons.length) out.push({ type: 'BUTTONS', buttons: s.buttons.map(text => ({ type: 'QUICK_REPLY', text })) });
    return out;
  }

  /**
   * Crea en WhatsApp la plantilla de cada envío cuyo contenido es nuevo o ha cambiado, y borra la anterior.
   * Devuelve los pasos con su plantilla apuntada. No lanza error si WhatsApp rechaza una: lo deja anotado en el paso.
   */
  async syncTemplates(campaignId: string, steps: CampaignStep[]): Promise<CampaignStep[]> {
    const ycloud = (this.inbox as any).ycloud;
    for (const s of steps) {
      if (!s.text || (s.media_type && !s.media_url)) continue;
      const hash = stepHash(s);
      if (s.tpl?.hash === hash && s.tpl.status !== 'ERROR') continue;
      const old = s.tpl?.name;
      const name = `wayp_${campaignId.replace(/-/g, '').slice(0, 6)}_${s.id}_${hash}`;
      try {
        await ycloud.createTemplate({ name, category: 'MARKETING', language: 'es_ES', components: CampaignsService.templateComponents(s) });
        s.tpl = { name, hash, status: 'PENDING', checked_at: new Date().toISOString() };
        if (old && old !== name) await ycloud.deleteTemplate(old).catch(() => undefined);
      } catch (err: any) {
        const reason = JSON.stringify(err?.response?.data?.error?.message ?? err?.response?.data ?? err?.message ?? '').slice(0, 300);
        this.logger.warn(`Plantilla ${name}: ${reason}`);
        s.tpl = { name, hash: '', status: 'ERROR', reason, checked_at: new Date().toISOString() };
      }
    }
    return steps;
  }

  /** Cada 5 minutos: mira en WhatsApp si las plantillas pendientes ya están aprobadas o rechazadas. */
  @Cron('40 */5 * * * *')
  async refreshTemplates(): Promise<void> {
    if (LicenseService.blocked()) return;
    if (!(await this.hasTables())) return;
    const { data } = await this.sb.from('wa_campaigns').select('id, steps');
    const pending = ((data ?? []) as any[]).filter(c => (c.steps ?? []).some((s: CampaignStep) => s.tpl && !['APPROVED', 'REJECTED', 'ERROR'].includes(s.tpl.status)));
    if (!pending.length) return;
    let list: any[] = [];
    try { list = await (this.inbox as any).ycloud.listTemplates(); } catch (err: any) { this.logger.warn(`refreshTemplates: ${err.message}`); return; }
    for (const c of pending) {
      let changed = false;
      for (const s of c.steps as CampaignStep[]) {
        const t = s.tpl && list.find(x => x.name === s.tpl!.name);
        if (!s.tpl || !t || t.status === s.tpl.status) continue;
        s.tpl = { ...s.tpl, status: String(t.status), reason: t.reason ?? t.rejectedReason ?? t.statusUpdateEvent ?? undefined, checked_at: new Date().toISOString() };
        changed = true;
      }
      if (changed) await this.sb.from('wa_campaigns').update({ steps: c.steps }).eq('id', c.id);
    }
  }
}
