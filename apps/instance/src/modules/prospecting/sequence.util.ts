/**
 * Reglas de la secuencia de mensajes de prospección (correo y plantillas de WhatsApp).
 * Todo aquí es puro (sin base de datos ni envíos) para poder probarlo.
 *
 * Decisiones fijadas con Ignacio (17-dic-2026):
 *  - el siguiente paso se decide por CLIC en el enlace o RESPUESTA; la apertura solo se guarda como dato orientativo;
 *  - la plantilla de WhatsApp solo sale a quien ya dio permiso;
 *  - un negocio entra en la secuencia cuando él lo decide, nunca solo.
 */
import { isOwnSite } from './prospecting.util';

export type StepWhen = 'siempre' | 'clic' | 'sin_clic';
export interface SeqStep {
  id: string; channel: 'email' | 'whatsapp'; wait_days: number; when: StepWhen;
  subject: string; body: string;          // correo
  template: string; params: string[];     // WhatsApp
}
export interface Sequence {
  steps: SeqStep[]; link: string; link_text: string; daily_limit: number; paused: boolean;
  /** Lo único que se ofrece en esta campaña y qué es: el agente de WhatsApp se ciñe a ello con quien viene de aquí. */
  product: string; product_info: string;
  /** Negocios para los que el asistente preparó la campaña (solo una propuesta: no apunta ni envía a nadie). */
  audience?: SeqAudience;
  /** Cambios hechos a los mensajes tras revisar resultados, con las cifras que había en ese momento. */
  log?: SeqChange[];
}
export interface SeqChange { at: string; by: string; reason: string; steps: number[]; emailed: number; replied: number }
/** Limpia el registro de cambios (como mucho los 12 últimos). */
export function cleanLog(v: any): SeqChange[] {
  const one = (x: unknown, max: number) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  return (Array.isArray(v) ? v : []).filter(c => c && !Number.isNaN(Date.parse(String(c.at)))).slice(-12).map(c => ({
    at: new Date(c.at).toISOString(), by: one(c.by, 120), reason: one(c.reason, 400),
    steps: (Array.isArray(c.steps) ? c.steps : []).map((n: unknown) => Math.round(Number(n))).filter((n: number) => n >= 1 && n <= MAX_STEPS).slice(0, MAX_STEPS),
    emailed: Math.max(0, Math.round(Number(c.emailed) || 0)), replied: Math.max(0, Math.round(Number(c.replied) || 0)),
  }));
}
export interface SeqAudience { segment: string; label: string; search_id: string; lead_ids: string[] }

/** Limpia la lista de negocios previstos; sin ninguno válido no se guarda nada. */
export function cleanAudience(v: any): SeqAudience | undefined {
  const ids = [...new Set((Array.isArray(v?.lead_ids) ? v.lead_ids : []).map((x: unknown) => String(x)))].filter((x): x is string => /^[0-9a-f-]{36}$/i.test(x as string)).slice(0, 200);
  if (!ids.length) return undefined;
  const one = (x: unknown, max: number) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  return { segment: one(v?.segment, 80), label: one(v?.label, 120), search_id: /^[0-9a-f-]{36}$/i.test(String(v?.search_id ?? '')) ? String(v.search_id) : '', lead_ids: ids };
}

/** Cada envío guarda también lo que se envió (asunto y texto ya rellenos): la campaña puede cambiarse o borrarse después. */
export interface SeqSent { step_id: string; channel: 'email' | 'whatsapp'; at: string; to: string; message_id?: string; subject?: string; body?: string }
export interface SeqState {
  enrolled_at: string; step: number; last_sent_at: string | null;
  sent: SeqSent[]; skipped: { step_id: string; reason: string; at: string }[];
  opened_at?: string | null; opens?: number; clicked_at?: string | null; clicks?: number;
  replied_at?: string | null; replied_via?: 'email' | 'whatsapp' | null;
  /** Ha llegado una respuesta automática suya: se apunta, pero ni cuenta como respuesta ni para la campaña. */
  auto_reply_at?: string | null;
  /** «No era una respuesta»: los correos suyos hasta esta fecha no cuentan. */
  reply_ignored_at?: string | null;
  stopped_reason?: string; error?: string;
  /** Lo enviado en campañas anteriores: al entrar en otra no se pierde. */
  past?: SeqSent[];
  /** Informe pendiente de su conversación de WhatsApp con el agente. */
  wa_report?: WaReport;
}

/** Informe por correo de la conversación de WhatsApp: uno a los pocos minutos de empezar y otro cuando se calma. */
export interface WaReport { conv_id: string; last_in_at: string; due_at: string | null; kind: 'inicio' | 'resumen'; reported_at?: string; reported_msgs?: number }
export const WA_REPORT_FIRST_MIN = 3, WA_REPORT_QUIET_MIN = 15;

/** Al entrar un WhatsApp de un negocio de Prospección: cuándo toca el siguiente informe. Pura (probada). */
export function scheduleWaReport(prev: WaReport | undefined, convId: string, nowMs: number): WaReport {
  const iso = (ms: number) => new Date(ms).toISOString();
  const base = { ...(prev ?? {}), conv_id: convId, last_in_at: iso(nowMs) };
  // El primero ya está en marcha: no se mueve, para que llegue pronto aunque siga escribiendo.
  if (prev?.due_at && prev.kind === 'inicio') return { ...base, due_at: prev.due_at, kind: 'inicio' };
  const recent = !!prev?.reported_at && nowMs - Date.parse(prev.reported_at) < 2 * 3_600_000;
  // Conversación ya avisada hace poco: el resumen sale cuando lleve un rato callado (cada mensaje lo retrasa).
  if (recent) return { ...base, due_at: iso(nowMs + WA_REPORT_QUIET_MIN * 60_000), kind: 'resumen' };
  return { ...base, due_at: iso(nowMs + WA_REPORT_FIRST_MIN * 60_000), kind: 'inicio', reported_msgs: 0 };
}

/** Tras enviar (o saltarse) un informe: tras el primero queda programado el resumen; tras el resumen, nada. Pura (probada). */
export function afterWaReport(r: WaReport, msgs: number, sent: boolean, nowMs: number): WaReport {
  return { ...r, ...(sent ? { reported_at: new Date(nowMs).toISOString(), reported_msgs: msgs } : {}),
    kind: 'resumen', due_at: r.kind === 'inicio' ? new Date(nowMs + WA_REPORT_QUIET_MIN * 60_000).toISOString() : null };
}

/** ¿El enlace de la campaña lleva a WhatsApp? Entonces el clic no se avisa: lo que importa es si escribe. */
export function isWhatsappLink(link: unknown, appUrl: string): boolean {
  const l = String(link ?? '');
  return (!!appUrl && l.startsWith(`${appUrl.replace(/\/$/, '')}/wa/`)) || /^https:\/\/(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com)\//i.test(l);
}

export const SEQ_VARS = ['negocio', 'ciudad', 'tipo', 'frase', 'enlace'] as const;
export const MAX_STEPS = 6;
const DAY = 86_400_000;

const oneLine = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const multi = (v: unknown, max: number) => String(v ?? '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);

function unknownVars(text: string, allowed: readonly string[]): string[] {
  return [...new Set([...text.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)].map(m => m[1].toLowerCase()))].filter(v => !allowed.includes(v));
}

/** Valida y ordena lo que llega de la pantalla o de Claude. Lanza Error con un texto que se puede enseñar. */
export function cleanSequence(dto: any, previous?: Partial<Sequence> | null): Sequence {
  const link = oneLine(dto?.link, 500);
  if (link && !/^https:\/\/[^\s<>"']+$/i.test(link)) throw new Error('El enlace tiene que empezar por https://');
  const raw: any[] = Array.isArray(dto?.steps) ? dto.steps : [];
  if (raw.length > MAX_STEPS) throw new Error(`Como mucho ${MAX_STEPS} mensajes por secuencia.`);
  let linkSeen = false;
  const steps: SeqStep[] = raw.map((s, i) => {
    const n = i + 1;
    const channel = s?.channel === 'whatsapp' ? 'whatsapp' : 'email';
    const when: StepWhen = s?.when === 'clic' || s?.when === 'sin_clic' ? s.when : 'siempre';
    let wait = Math.round(Number(s?.wait_days) || 0);
    wait = i === 0 ? 0 : Math.max(1, Math.min(60, wait || 3));
    if (i === 0 && when !== 'siempre') throw new Error('El primer mensaje no puede depender de un clic: todavía no se ha enviado nada.');
    if (when !== 'siempre' && !linkSeen) throw new Error(`Mensaje ${n}: para decidir por clic, un correo anterior tiene que llevar el enlace ({{enlace}}).`);
    const step: SeqStep = { id: /^[a-z0-9]{6,16}$/.test(String(s?.id ?? '')) ? s.id : Math.random().toString(36).slice(2, 10), channel, wait_days: wait, when, subject: '', body: '', template: '', params: [] };
    if (channel === 'email') {
      step.subject = oneLine(s?.subject, 150); step.body = multi(s?.body, 3000);
      if (step.subject.length < 3) throw new Error(`Mensaje ${n}: falta el asunto del correo.`);
      if (step.body.length < 20) throw new Error(`Mensaje ${n}: el texto del correo es demasiado corto.`);
      const bad = [...unknownVars(step.subject, SEQ_VARS.filter(v => v !== 'enlace')), ...unknownVars(step.body, SEQ_VARS)];
      if (bad.length) throw new Error(`Mensaje ${n}: no conozco {{${bad[0]}}}. Se pueden usar ${SEQ_VARS.map(v => `{{${v}}}`).join(', ')} (el enlace, solo en el texto).`);
      if (/\{\{\s*enlace\s*\}\}/i.test(step.body)) { if (!link) throw new Error(`Mensaje ${n}: usa {{enlace}} pero no has indicado a qué página lleva.`); linkSeen = true; }
    } else {
      step.template = oneLine(s?.template, 80);
      if (!/^[a-z0-9_]{1,80}$/.test(step.template)) throw new Error(`Mensaje ${n}: elige una plantilla de WhatsApp aprobada.`);
      step.params = (Array.isArray(s?.params) ? s.params : []).slice(0, 10).map((p: unknown) => oneLine(p, 200));
      const bad = step.params.flatMap(p => unknownVars(p, SEQ_VARS.filter(v => v !== 'enlace')));
      if (bad.length) throw new Error(`Mensaje ${n}: no conozco {{${bad[0]}}} en las variables de la plantilla.`);
      if (step.params.some(p => !p)) throw new Error(`Mensaje ${n}: hay una variable de la plantilla sin rellenar.`);
    }
    return step;
  });
  return {
    steps, link, link_text: oneLine(dto?.link_text, 60) || 'Ver cómo funciona',
    daily_limit: Math.max(1, Math.min(50, Math.round(Number(dto?.daily_limit) || 20))),
    paused: dto?.paused === undefined ? !!previous?.paused : !!dto.paused,
    // Si quien guarda no los envía (una pantalla sin actualizar, Claude cambiando solo los mensajes), se conservan.
    product: dto?.product === undefined ? oneLine(previous?.product, 80) : oneLine(dto.product, 80),
    product_info: dto?.product_info === undefined ? multi(previous?.product_info, 1500) : multi(dto.product_info, 1500),
    ...(() => { const au = cleanAudience(dto?.audience === undefined ? previous?.audience : dto.audience); return au ? { audience: au } : {}; })(),
    // El registro de cambios no lo escribe la pantalla: se conserva el guardado salvo que el programa añada uno.
    ...(() => { const log = cleanLog(dto?.log === undefined ? previous?.log : dto.log); return log.length ? { log } : {}; })(),
  };
}

/** El nombre tal como se escribe en un correo: sin las comillas sueltas que a veces trae la ficha de Google («Centro " Pablo"»). */
export function businessName(v: unknown): string { return oneLine(String(v ?? '').replace(/["“”«»]/g, ' ').replace(/\s+([,.])/g, '$1'), 120); }

export interface LeadVars { name?: string | null; city?: string | null; category?: string | null; angle?: string | null }
/** Sustituye las variables de un texto (todas menos el enlace, que depende del canal). */
export function fillVars(text: string, l: LeadVars): string {
  const v: Record<string, string> = { negocio: businessName(l.name), ciudad: oneLine(l.city, 80), tipo: oneLine(l.category, 80).toLowerCase(), frase: oneLine(l.angle, 300) };
  return text.replace(/\{\{\s*(negocio|ciudad|tipo|frase)\s*\}\}/gi, (_m, k: string) => v[k.toLowerCase()] ?? '');
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Cuerpo del correo en HTML y en texto. El enlace va con un texto (no con la dirección escrita: una dirección
 * visible distinta de la real hace saltar los filtros de suplantación). El pie dice de dónde sale el contacto
 * y cómo dejar de recibir correos.
 */
export function buildEmail(o: { body: string; lead: LeadVars; linkUrl: string; linkText: string; unsubUrl: string; pixelUrl?: string }): { html: string; text: string } {
  const body = fillVars(o.body, o.lead);
  const paragraphs = body.split(/\n{2,}/).map(p => {
    // El enlace solo en su párrafo sale como botón; dentro de una frase, como enlace de texto.
    if (/^\s*\{\{\s*enlace\s*\}\}\s*$/i.test(p)) {
      return o.linkUrl ? `<p style="margin:6px 0 20px"><a href="${esc(o.linkUrl)}" style="display:inline-block;background:#6366f1;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:8px">${esc(o.linkText)}</a></p>` : '';
    }
    const safe = esc(p).replace(/\n/g, '<br>').replace(/\{\{\s*enlace\s*\}\}/gi, o.linkUrl ? `<a href="${esc(o.linkUrl)}" style="color:#6366f1;font-weight:600">${esc(o.linkText)}</a>` : '');
    return `<p style="margin:0 0 14px">${safe}</p>`;
  }).join('');
  const foot = 'Te escribo porque he visto la ficha pública de vuestro negocio en Google Maps.';
  const html = `<div data-prospect="1">${paragraphs}</div>
<p style="margin:26px 0 0;color:#9ca3af;font-size:12px;line-height:1.5">${foot} Si prefieres que no te escriba más, <a href="${esc(o.unsubUrl)}" style="color:#9ca3af">dímelo aquí</a> y no vuelvo a hacerlo.</p>${o.pixelUrl ? `<img src="${esc(o.pixelUrl)}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">` : ''}`;
  const text = `${body.replace(/\{\{\s*enlace\s*\}\}/gi, o.linkUrl ? `${o.linkText}: ${o.linkUrl}` : '')}\n\n--\n${foot} Si prefieres que no te escriba más: ${o.unsubUrl}`;
  return { html, text };
}

export interface LeadFactsSeq { hasEmail: boolean; hasPhone: boolean; waConsent: boolean }
export type SeqAction =
  | { type: 'send'; index: number; step: SeqStep }
  | { type: 'skip'; index: number; step: SeqStep; reason: string }
  | { type: 'wait'; at: number }
  | { type: 'done' };

/** Qué toca hacer ahora con un negocio. No envía nada: solo decide. */
export function nextAction(seq: Pick<Sequence, 'steps'>, st: SeqState, now: number, f: LeadFactsSeq): SeqAction {
  const step = seq.steps[st.step];
  if (!step) return { type: 'done' };
  const base = Date.parse(st.last_sent_at || st.enrolled_at) || now;
  const due = base + step.wait_days * DAY;
  if (now < due) return { type: 'wait', at: due };
  const skip = (reason: string): SeqAction => ({ type: 'skip', index: st.step, step, reason });
  if (step.when === 'clic' && !st.clicked_at) return skip('No pulsó el enlace');
  if (step.when === 'sin_clic' && st.clicked_at) return skip('Ya pulsó el enlace');
  if (step.channel === 'email' && !f.hasEmail) return skip('No tiene correo');
  if (step.channel === 'whatsapp' && !f.hasPhone) return skip('No tiene móvil');
  if (step.channel === 'whatsapp' && !f.waConsent) return skip('No ha dado permiso para WhatsApp');
  return { type: 'send', index: st.step, step };
}

/** Los correos solo salen de lunes a viernes, de 9:00 a 18:59, hora del negocio. */
export function inSendWindow(now: Date, tz = 'Europe/Madrid'): boolean {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', hour12: false }).formatToParts(now);
  const wd = p.find(x => x.type === 'weekday')?.value ?? '', h = Number(p.find(x => x.type === 'hour')?.value ?? -1);
  return !['Sat', 'Sun'].includes(wd) && h >= 9 && h < 19;
}

/** Comienzo del día de hoy (hora del negocio) como instante. */
export function dayStart(now: Date, tz = 'Europe/Madrid'): Date {
  const local = new Date(now.toLocaleString('en-US', { timeZone: tz }));
  const offset = local.getTime() - now.getTime();
  local.setHours(0, 0, 0, 0);
  return new Date(local.getTime() - offset);
}

const BOT_UA = /bot|crawl|spider|scan|preview|proxy|curl|wget|python|java\/|okhttp|go-http|headless|phantom|safelinks|barracuda|proofpoint|mimecast|symantec|trendmicro|urldefense|GoogleImageProxy|ggpht/i;
/**
 * ¿Parece una máquina y no una persona? Los filtros de correo abren los enlaces nada más llegar el mensaje:
 * un clic en los dos primeros minutos, o sin navegador reconocible, no se cuenta.
 */
export function isAutomatedHit(ua: string | undefined, msSinceSend: number, kind: 'click' | 'open' = 'click'): boolean {
  const u = String(ua ?? '');
  if (kind === 'click') return !u || BOT_UA.test(u) || msSinceSend < 120_000;
  // Aperturas: Gmail y Apple cargan las imágenes por su cuenta; solo se descartan las de los primeros segundos.
  return msSinceSend < 20_000;
}

const NO_PERSON = /^(mailer-daemon|postmaster|no-?reply|noreply|do-?not-?reply|bounce|bounces|notifications?)@/i;
const FREE_MAIL = /^(gmail|googlemail|hotmail|outlook|live|msn|yahoo|icloud|me|telefonica|movistar|orange|ono|terra|proton|protonmail|gmx|aol)\./i;
export interface InboxMsg { from: { address: string }[]; date: string; /** Lo ha mandado una máquina («hemos recibido tu mensaje»). */ auto?: boolean }
export interface ReplyCandidate { id: string; emails: string[]; domain: string; first_sent_at: string; /** Hasta esta fecha no se miran: Ignacio ha dicho que no era una respuesta. */ ignore_until?: string | null }
/**
 * Qué negocios han contestado por correo: un mensaje recibido después del primer envío desde una de sus
 * direcciones o desde su propio dominio (no desde un dominio de correo gratuito, que comparte medio mundo).
 * Las respuestas automáticas no cuentan; con `auto` se buscan justo esas, solo para dejarlo apuntado.
 */
export function matchReplies(leads: ReplyCandidate[], inbox: InboxMsg[], auto = false): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of inbox) {
    if (!!m.auto !== auto) continue;
    const at = Date.parse(m.date);
    for (const f of m.from ?? []) {
      const addr = String(f.address ?? '').toLowerCase();
      if (!addr.includes('@') || NO_PERSON.test(addr)) continue;
      const dom = addr.split('@')[1] ?? '';
      for (const l of leads) {
        if (out.has(l.id) || !(at > Date.parse(l.first_sent_at)) || (l.ignore_until && at <= Date.parse(l.ignore_until))) continue;
        const same = l.emails.map(e => e.toLowerCase()).includes(addr)
          || (!!l.domain && isOwnSite(l.domain) && !FREE_MAIL.test(dom) && (dom === l.domain || dom.endsWith(`.${l.domain}`)));
        if (same) out.set(l.id, new Date(at).toISOString());
      }
    }
  }
  return out;
}

export interface SeqLeadRow { seq_state?: string | null; seq?: SeqState | null }
/** Resumen de una secuencia. Las aperturas son orientativas y así se llaman. */
export function seqSummary(leads: SeqLeadRow[]) {
  const s = { total: 0, active: 0, finished: 0, stopped: 0, emailed: 0, emails: 0, whatsapps: 0, opened_approx: 0, clicked: 0, replied: 0, unsubscribed: 0, errors: 0 };
  for (const l of leads) {
    if (!l.seq_state || !l.seq) continue;
    s.total++;
    if (l.seq_state === 'activo') s.active++; else if (l.seq_state === 'terminado') s.finished++; else s.stopped++;
    for (const x of l.seq.sent ?? []) x.channel === 'email' ? s.emails++ : s.whatsapps++;
    if ((l.seq.sent ?? []).some(x => x.channel === 'email')) s.emailed++;
    if (l.seq.opened_at) s.opened_approx++;
    if (l.seq.clicked_at) s.clicked++;
    if (l.seq.replied_at) s.replied++;
    if (l.seq.stopped_reason === 'baja') s.unsubscribed++;
    if (l.seq.error) s.errors++;
  }
  return s;
}

export function describeStep(s: SeqStep, i: number): string {
  const when = i === 0 ? 'al entrar' : `${s.wait_days} día${s.wait_days === 1 ? '' : 's'} después`;
  const cond = s.when === 'clic' ? ' · solo si pulsó el enlace' : s.when === 'sin_clic' ? ' · solo si NO pulsó el enlace' : '';
  return s.channel === 'email'
    ? `${i + 1}. Correo (${when}${cond})\n   Asunto: ${s.subject}\n   ${s.body.replace(/\n/g, '\n   ')}`
    : `${i + 1}. WhatsApp (${when}${cond}) · solo a quien dio permiso\n   Plantilla: ${s.template}${s.params.length ? `\n   Variables: ${s.params.join(' | ')}` : ''}`;
}

/**
 * El botón del correo lleva a nuestra página de WhatsApp (/wa/…) con una señal propia del negocio, que esa página
 * conserva hasta el mensaje: así se sabe quién escribe aunque lo haga desde otro teléfono. A otra web no se añade nada.
 */
export function withProspectMark(link: string, token: string, appUrl: string): string {
  const base = String(appUrl ?? '').replace(/\/$/, '');
  if (!base || !/^[0-9a-f]{32}$/.test(token) || !link.startsWith(`${base}/wa/`)) return link;
  try { const u = new URL(link); u.searchParams.set('utm_content', `p-${token}`); return u.toString(); } catch { return link; }
}
/** La señal anterior, leída de vuelta (del origen de la conversación). Cadena vacía si no es una señal nuestra. */
export function prospectMark(v: unknown): string { return /^p-([0-9a-f]{32})$/.exec(String(v ?? ''))?.[1] ?? ''; }

/**
 * ¿Pide que no le escribamos más? Se usa con lo que un negocio contactado responde por WhatsApp. Estricta a
 * propósito: un «no me interesa» a secas no es una baja (para eso está la respuesta, que ya para la campaña).
 */
export function asksToStop(text: unknown): boolean {
  const t = String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  return /\bno (me|nos|le|les) (escrib|mand|envi)[a-z]* (mas|nada)\b/.test(t)
    || /\bdej(a|ad|en|e|ar) de (escribir|mandar|enviar)/.test(t)
    || /\bno (quiero|queremos|deseo|deseamos) (recibir )?(mas|ningun) (correos?|emails?|e-mails?|mails?|mensajes?|publicidad)/.test(t)
    || /\b(dar|dad|den|da)(me|nos) de baja\b/.test(t)
    || /\b(borra|borrad|borren|elimina|eliminad|eliminen|quita|quitad|quiten)(me|nos) de (vuestra|su|la|tu) (lista|base)/.test(t);
}
