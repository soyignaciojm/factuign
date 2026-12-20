/**
 * Embudo de Prospección: de los negocios encontrados a los clientes, por búsqueda y por campaña de correo, con lo
 * que cuesta cada paso. Todo puro (sin base de datos) para poder probarlo.
 */
import type { SeqState } from './sequence.util';

/** Con menos negocios a los que ya se les ha enviado el primer correo, una diferencia entre campañas es casualidad. */
export const MIN_SAMPLE = 30;

export interface FunnelLead {
  id: string; name?: string | null; stage?: string | null; emails?: string[] | null; phone_e164?: string | null;
  seq_id?: string | null; seq_state?: string | null; seq?: Partial<SeqState> | null;
  created_at?: string | null;
  /** Se ha hecho cliente después de encontrarlo (se reconoce por su correo, su teléfono o su conversación de WhatsApp). */
  client?: boolean;
  /** Ya era cliente antes de que la búsqueda lo encontrara: no es un cliente conseguido con la prospección. */
  was_client?: boolean;
}

export interface Funnel {
  businesses: number; with_email: number; in_campaign: number;
  /** Negocios a los que ya les ha salido al menos un correo, y cuántos correos en total. */
  emailed: number; emails_sent: number;
  clicked: number; replied: number; unsubscribed: number; not_interested: number;
  appointments: number; clients: number;
  /** Negocios que ya eran clientes antes de encontrarlos (no cuentan como conseguidos). */
  were_clients: number;
}

const sentOf = (l: FunnelLead) => [...(l.seq?.past ?? []), ...(l.seq?.sent ?? [])].filter(s => s?.channel === 'email');

export function funnelOf(leads: FunnelLead[]): Funnel {
  const f: Funnel = { businesses: 0, with_email: 0, in_campaign: 0, emailed: 0, emails_sent: 0, clicked: 0, replied: 0, unsubscribed: 0, not_interested: 0, appointments: 0, clients: 0, were_clients: 0 };
  for (const l of leads) {
    f.businesses++;
    if ((l.emails ?? []).length) f.with_email++;
    if (l.seq_id || l.seq?.enrolled_at) f.in_campaign++;
    const sent = sentOf(l);
    if (sent.length) { f.emailed++; f.emails_sent += sent.length; }
    if (l.seq?.clicked_at) f.clicked++;
    if (l.seq?.replied_at) f.replied++;
    if (l.seq?.stopped_reason === 'baja') f.unsubscribed++;
    if (l.stage === 'no_interesado') f.not_interested++;
    // Quien ya es cliente pasó antes por la cita aunque no se apuntara.
    if (l.stage === 'cita' || l.client) f.appointments++;
    if (l.client) f.clients++;
    if (l.was_client) f.were_clients++;
  }
  return f;
}

const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;
/** Coste por unidad; `null` cuando todavía no hay ninguna (no se divide entre cero ni se inventa un número). */
export const costPer = (cost: number, n: number): number | null => (n > 0 && cost > 0 ? round(cost / n) : null);
/** Porcentaje con un decimal; `null` sin base. */
export const rate = (n: number, of: number): number | null => (of > 0 ? round((n / of) * 100, 1) : null);

export interface FunnelCost { search: number; ai: number; total: number }
export function costsOf(f: Funnel, cost: FunnelCost) {
  return { per_business: costPer(cost.total, f.businesses), per_reply: costPer(cost.total, f.replied), per_appointment: costPer(cost.total, f.appointments), per_client: costPer(cost.total, f.clients) };
}

export interface CampaignResult { id: string; name: string; funnel: Funnel; reply_rate: number | null; click_rate: number | null; unsub_rate: number | null; enough: boolean; missing: number }
/** Resultado de una campaña de correo. `enough` = ya hay negocios suficientes para sacar conclusiones. */
export function campaignResult(id: string, name: string, leads: FunnelLead[]): CampaignResult {
  const funnel = funnelOf(leads);
  return { id, name, funnel, reply_rate: rate(funnel.replied, funnel.emailed), click_rate: rate(funnel.clicked, funnel.emailed), unsub_rate: rate(funnel.unsubscribed, funnel.emailed),
    enough: funnel.emailed >= MIN_SAMPLE, missing: Math.max(0, MIN_SAMPLE - funnel.emailed) };
}

/**
 * Qué se puede decir al comparar campañas. Solo hay ganadora cuando las dos comparadas tienen datos suficientes
 * y la diferencia de respuestas es de al menos 5 puntos; si no, se dice que todavía no se sabe.
 */
export function compare(list: CampaignResult[]): { verdict: 'sin_envios' | 'pocos_datos' | 'empate' | 'ganadora'; text: string; best?: string; worst?: string } {
  const sent = list.filter(c => c.funnel.emailed > 0);
  if (!sent.length) return { verdict: 'sin_envios', text: 'Todavía no ha salido ningún correo: no hay nada que comparar.' };
  const ok = sent.filter(c => c.enough).sort((a, b) => (b.reply_rate ?? 0) - (a.reply_rate ?? 0));
  if (ok.length < 2) {
    const most = Math.max(...sent.map(c => c.funnel.emailed));
    return { verdict: 'pocos_datos', text: `Todavía no hay datos suficientes para decir qué mensaje funciona mejor: hacen falta al menos ${MIN_SAMPLE} negocios con el primer correo enviado en dos campañas (la que más lleva, ${most}). Con tan pocos, una diferencia es casualidad.` };
  }
  const best = ok[0], worst = ok[ok.length - 1], gap = (best.reply_rate ?? 0) - (worst.reply_rate ?? 0);
  const pc = (n: number | null) => String(n ?? 0).replace('.', ',');
  if (gap < 5) return { verdict: 'empate', text: `Las campañas con datos suficientes responden parecido (entre ${pc(worst.reply_rate)} % y ${pc(best.reply_rate)} %): no hay un mensaje claramente mejor.` };
  return { verdict: 'ganadora', best: best.id, worst: worst.id, text: `«${best.name}» consigue más respuestas (${pc(best.reply_rate)} %) que «${worst.name}» (${pc(worst.reply_rate)} %).` };
}

const digits9 = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-9);
/** Por cada dato, la fecha de alta del cliente más reciente que lo tiene (0 si no se sabe). */
export interface ClientKeys { emails: Map<string, number>; phones: Map<string, number>; conversations: Set<string> }
/** Datos por los que se reconoce a un cliente: sus correos, los 9 últimos dígitos de su teléfono y sus conversaciones. */
export function clientKeys(clients: any[], clientConversations: string[] = []): ClientKeys {
  const emails = new Map<string, number>(), phones = new Map<string, number>();
  const put = (m: Map<string, number>, k: string, at: number) => m.set(k, Math.max(m.get(k) ?? 0, at));
  for (const c of clients) {
    const at = Date.parse(String(c?.created_at ?? '')) || 0;
    for (const k of ['email', 'contact_email', 'billing_email']) { const e = String(c?.[k] ?? '').trim().toLowerCase(); if (e.includes('@')) put(emails, e, at); }
    for (const k of ['phone_whatsapp', 'phone']) { const p = digits9(c?.[k]); if (p.length === 9) put(phones, p, at); }
  }
  return { emails, phones, conversations: new Set(clientConversations) };
}
/**
 * ¿Este negocio es cliente? Nunca por el nombre: solo por correo, teléfono o conversación unida a un cliente.
 * `won` = se dio de alta como cliente después de encontrarlo; `before` = ya lo era (no lo ha traído la prospección).
 */
export function clientMatch(l: FunnelLead, k: ClientKeys): 'won' | 'before' | null {
  const dates: number[] = [];
  for (const e of l.emails ?? []) { const at = k.emails.get(String(e).trim().toLowerCase()); if (at !== undefined) dates.push(at); }
  const p = digits9(l.phone_e164);
  if (p.length === 9 && k.phones.has(p)) dates.push(k.phones.get(p)!);
  const conv = (l.seq as any)?.wa_report?.conv_id;
  if (!dates.length) return conv && k.conversations.has(String(conv)) ? 'won' : null;
  const found = Date.parse(String(l.created_at ?? '')) || 0;
  // Sin fechas no se puede saber el orden: se cuenta como cliente.
  return !found || dates.some(at => !at || at > found) ? 'won' : 'before';
}
export const isClient = (l: FunnelLead, k: ClientKeys): boolean => clientMatch(l, k) !== null;

export interface StepResult { n: number; subject: string; sent: number; replied_after: number }
/** Por cada correo de la campaña: a cuántos negocios les ha salido y cuántos respondieron teniéndolo como último recibido. */
export function stepResults(steps: { id: string; channel: string; subject: string }[], leads: FunnelLead[]): StepResult[] {
  return steps.map((st, i) => {
    let sent = 0, replied = 0;
    for (const l of leads) {
      const mine = (l.seq?.sent ?? []).filter(x => x?.channel === 'email');
      if (!mine.some(x => x.step_id === st.id)) continue;
      sent++;
      if (l.seq?.replied_at && mine[mine.length - 1]?.step_id === st.id) replied++;
    }
    return { n: i + 1, subject: st.channel === 'email' ? st.subject : 'Plantilla de WhatsApp', sent, replied_after: replied };
  });
}
