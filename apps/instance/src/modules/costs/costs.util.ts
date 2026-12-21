/** Cálculo de costes de IA y resúmenes. Sin dependencias: se prueba solo. */

export interface AiUsage {
  prompt_tokens?: number; completion_tokens?: number; total_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number };
}

/**
 * Precio en USD por millón de tokens: [modelo, entrada, entrada repetida (con descuento), salida].
 * Se busca por el principio del nombre, así que el más largo va antes («gpt-5.4-mini» antes que «gpt-5.4»).
 * Si OpenAI o Anthropic cambian un precio hay que cambiarlo aquí: el programa no lo consulta.
 */
export const AI_PRICES: [string, number, number, number][] = [
  ['gpt-5.4-mini', 0.75, 0.075, 4.5],
  ['gpt-5.4-nano', 0.2, 0.02, 1.25],
  ['gpt-5.4', 2.5, 0.25, 15],
  // Precio tomado de comparadores el 19-dic-2026 (5 / 0,50 / 30 USD por millón); la página oficial no se pudo leer: revisar.
  ['gpt-5.5', 5, 0.5, 30],
  ['gpt-4.1-mini', 0.4, 0.1, 1.6],
  ['gpt-4.1-nano', 0.1, 0.025, 0.4],
  ['gpt-4.1', 2, 0.5, 8],
  ['gpt-4o-mini', 0.15, 0.075, 0.6],
  ['gpt-4o', 2.5, 1.25, 10],
  // Claude (tarifa pública, nov-2026). El segundo es el que entra si el principal declina una consulta.
  ['claude-opus-5-5', 4, 0.2, 20],
  ['claude-opus', 5, 0.5, 25],
  // Gemini, la IA de apoyo (tarifa pública, dic-2026). Los «flash» cuestan la mitad hasta el 31-dic-2026: va ya el de enero.
  ['gemini-3.5-flash-lite', 0.3, 0.03, 2.5],
  ['gemini-3.1-flash-lite', 0.25, 0.025, 1.5],
  ['gemini-3.8-flash', 1.5, 0.15, 7.5],
  ['gemini-3.6-flash', 1.5, 0.15, 7.5],
  ['text-embedding-3-small', 0.02, 0.02, 0],
  ['text-embedding-3-large', 0.13, 0.13, 0],
];
/** Transcripción de audios (whisper-1): USD por minuto. */
export const AUDIO_PRICE_PER_MINUTE = 0.006;
/** Precio que se aplica a un modelo que no está en la lista (el del modelo del agente); el apunte queda como estimado. */
const UNKNOWN = AI_PRICES[2];

const int = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function aiCost(model: string, usage?: AiUsage | null) {
  const name = String(model ?? '');
  const price = AI_PRICES.find(p => name.startsWith(p[0]));
  const [, pin, pcached, pout] = price ?? UNKNOWN;
  const total = int(usage?.prompt_tokens);
  const cached = Math.min(total, int(usage?.prompt_tokens_details?.cached_tokens));
  const out = int(usage?.completion_tokens);
  // Claude cobra un 25 % más lo que guarda para repetirlo después con descuento.
  const written = Math.min(total - cached, int(usage?.prompt_tokens_details?.cache_write_tokens));
  return {
    tokens_in: total, tokens_cached: cached, tokens_out: out,
    amount: round6(((total - cached + written * 0.25) * pin + cached * pcached + out * pout) / 1e6),
    estimated: !price || !usage,
  };
}

export function audioCost(seconds: number) {
  const s = Number(seconds);
  return round6((Number.isFinite(s) && s > 0 ? s : 0) / 60 * AUDIO_PRICE_PER_MINUTE);
}

/** Tokens aproximados de un texto cuando el proveedor no los devuelve. */
export const roughTokens = (chars: number) => Math.ceil(Math.max(0, chars) / 3.5);

export interface CostRow {
  created_at: string; source: 'ai' | 'whatsapp' | 'apify'; kind: string; model: string | null;
  conversation_id: string | null; client_id: string | null;
  tokens_in: number; tokens_cached: number; tokens_out: number; amount: number | string; currency: string; estimated: boolean;
}

/** Día (AAAA-MM-DD) en la hora del negocio. */
export function localDay(iso: string, tz = 'Europe/Madrid'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

const add = (m: Map<string, any>, key: string, init: () => any, fn: (o: any) => void) => { let o = m.get(key); if (!o) { o = init(); m.set(key, o); } fn(o); };
const fix = (o: any) => { for (const k of Object.keys(o)) if (typeof o[k] === 'number' && !Number.isInteger(o[k])) o[k] = round6(o[k]); return o; };

/**
 * Resume una lista de apuntes. Los importes van separados por moneda: la IA se paga en USD y las plantillas
 * en la moneda de la cuenta de YCloud, y aquí no se convierte nada.
 */
export function summarize(rows: CostRow[], tz = 'Europe/Madrid') {
  const totals = new Map<string, any>(), days = new Map<string, any>(), kinds = new Map<string, any>(), models = new Map<string, any>(), convs = new Map<string, any>();
  for (const r of rows) {
    const amount = Number(r.amount) || 0, cur = r.currency || 'USD', ai = r.source === 'ai';
    // Las búsquedas de negocios (Apify) no son IA ni WhatsApp: van aparte y sin persona.
    const search = r.source === 'apify';
    add(totals, cur, () => ({ currency: cur, ai: 0, whatsapp: 0, search: 0, total: 0, ai_calls: 0, templates: 0, searches: 0 }), o => {
      o.total += amount; if (search) { o.search += amount; o.searches++; } else if (ai) { o.ai += amount; o.ai_calls++; } else { o.whatsapp += amount; o.templates++; }
    });
    const day = localDay(r.created_at, tz);
    add(days, `${day}|${cur}`, () => ({ day, currency: cur, ai: 0, whatsapp: 0, search: 0 }), o => { if (search) o.search += amount; else if (ai) o.ai += amount; else o.whatsapp += amount; });
    add(kinds, `${r.source}|${r.kind}|${cur}`, () => ({ source: r.source, kind: r.kind, currency: cur, amount: 0, count: 0 }), o => { o.amount += amount; o.count++; });
    if (ai) add(models, `${r.model ?? ''}|${cur}`, () => ({ model: r.model ?? '', currency: cur, amount: 0, count: 0, tokens_in: 0, tokens_cached: 0, tokens_out: 0 }), o => {
      o.amount += amount; o.count++; o.tokens_in += r.tokens_in; o.tokens_cached += r.tokens_cached; o.tokens_out += r.tokens_out;
    });
    // Por persona: la conversación si la hay; si no (borradores de correo, conversación borrada), el cliente.
    const who = search ? '' : r.conversation_id ? `c:${r.conversation_id}` : r.client_id ? `k:${r.client_id}` : '';
    if (who) add(convs, `${who}|${cur}`, () => ({ conversation_id: r.conversation_id, client_id: r.client_id, currency: cur, ai: 0, whatsapp: 0, total: 0, ai_calls: 0, templates: 0, last: r.created_at }), o => {
      o.total += amount; if (ai) { o.ai += amount; o.ai_calls++; } else { o.whatsapp += amount; o.templates++; }
      if (r.client_id && !o.client_id) o.client_id = r.client_id;
      if (r.created_at > o.last) o.last = r.created_at;
    });
  }
  const list = (m: Map<string, any>) => [...m.values()].map(fix);
  const people = list(convs).sort((a, b) => b.total - a.total);
  const withAi = people.filter(p => p.conversation_id && p.ai_calls > 0 && p.currency === 'USD');
  return {
    totals: list(totals).sort((a, b) => b.total - a.total),
    by_day: list(days).sort((a, b) => a.day.localeCompare(b.day)),
    by_kind: list(kinds).sort((a, b) => b.amount - a.amount),
    by_model: list(models).sort((a, b) => b.amount - a.amount),
    people,
    ai_per_conversation: withAi.length ? round6(withAi.reduce((s, p) => s + p.ai, 0) / withAi.length) : 0,
    conversations_with_ai: withAi.length,
  };
}

/**
 * Qué hacer con un aviso de estado de YCloud. El precio que llega mientras el mensaje está «enviado» es
 * provisional (YCloud llegó a comunicar 0,02 USD por una respuesta que luego resultó gratuita): solo cuenta
 * el de un mensaje entregado o leído. Si al final es gratis o falla, se borra lo que se hubiera apuntado.
 */
export function whatsappCharge(wam: any): { action: 'skip' } | { action: 'delete' } | { action: 'save'; amount: number; currency: string; kind: string } {
  const status = String(wam?.status ?? '').toLowerCase();
  if (status === 'failed') return { action: 'delete' };
  if (status !== 'delivered' && status !== 'read') return { action: 'skip' };
  const price = Number(wam?.totalPrice);
  if (wam?.totalPrice == null || !Number.isFinite(price)) return { action: 'skip' };
  if (price <= 0 || String(wam?.pricingType ?? '').toLowerCase().startsWith('free')) return { action: 'delete' };
  return {
    action: 'save', amount: round6(price), currency: String(wam?.currency ?? 'USD').toUpperCase().slice(0, 3),
    kind: String(wam?.pricingCategory ?? 'plantilla').toLowerCase().slice(0, 40),
  };
}

/** Canal al que pertenece un gasto. `web` = la conversación es del chat de la web. */
export type CostChannel = 'whatsapp' | 'web' | 'correos' | 'informes' | 'campanas' | 'prospeccion' | 'conocimiento' | 'plantillas';
export const CHANNEL_ORDER: CostChannel[] = ['whatsapp', 'web', 'correos', 'informes', 'campanas', 'prospeccion', 'conocimiento', 'plantillas'];

/** Los tres gastos de Prospección: buscar negocios (Apify), puntuarlos (IA) y preparar campañas y correos (IA). */
export const KIND_PROSPECT_SEARCH = 'prospeccion_busqueda', KIND_PROSPECT_SCORE = 'prospeccion', KIND_PROSPECT_EMAILS = 'prospeccion_correos';
const PROSPECTING_KINDS = [KIND_PROSPECT_SEARCH, KIND_PROSPECT_SCORE, KIND_PROSPECT_EMAILS];

/** Convierte las búsquedas de Prospección (su coste lo comunica Apify al terminar) en apuntes, sin guardarlos. */
export function searchRows(searches: { cost_usd?: unknown; finished_at?: string | null; created_at?: string | null }[]): CostRow[] {
  return searches.filter(c => Number(c.cost_usd) > 0 && (c.finished_at || c.created_at)).map(c => ({
    created_at: String(c.finished_at || c.created_at), source: 'apify' as const, kind: KIND_PROSPECT_SEARCH, model: null, conversation_id: null, client_id: null,
    tokens_in: 0, tokens_cached: 0, tokens_out: 0, amount: round6(Number(c.cost_usd)), currency: 'USD', estimated: false,
  }));
}

/** Prospección desglosada (en dólares): buscar, puntuar, preparar campañas y correos, y el total. */
export function prospectingBreakdown(rows: CostRow[]) {
  const o = { search: 0, searches: 0, scoring: 0, scoring_calls: 0, emails: 0, emails_calls: 0, total: 0, currency: 'USD' };
  for (const r of rows) {
    if ((r.currency || 'USD') !== 'USD') continue;
    const a = Number(r.amount) || 0;
    if (r.source === 'apify') { o.search += a; o.searches++; }
    else if (r.source === 'ai' && r.kind === KIND_PROSPECT_SCORE) { o.scoring += a; o.scoring_calls++; }
    else if (r.source === 'ai' && r.kind === KIND_PROSPECT_EMAILS) { o.emails += a; o.emails_calls++; }
    else continue;
    o.total += a;
  }
  return fix(o);
}

export function channelOf(r: Pick<CostRow, 'source' | 'kind' | 'conversation_id'>, webConversations: Set<string>): CostChannel {
  if (r.source === 'whatsapp') return 'plantillas';
  if (r.source === 'apify' || PROSPECTING_KINDS.includes(r.kind)) return 'prospeccion';
  if (r.kind === 'correo') return 'correos';
  if (r.kind === 'informe') return 'informes';
  if (r.kind === 'campana') return 'campanas';
  if (r.conversation_id) return webConversations.has(r.conversation_id) ? 'web' : 'whatsapp';
  // Búsquedas en la base de conocimiento sin conversación (p. ej. al guardar un documento).
  return r.kind === 'conocimiento' || r.kind === 'configurar_agente' ? 'conocimiento' : 'whatsapp';
}

/** Gasto por canal y moneda, siempre en el mismo orden. */
export function byChannel(rows: CostRow[], webConversations: Set<string>) {
  const m = new Map<string, { channel: CostChannel; currency: string; amount: number; count: number }>();
  for (const r of rows) {
    const channel = channelOf(r, webConversations), cur = r.currency || 'USD', k = `${channel}|${cur}`;
    const o = m.get(k) ?? { channel, currency: cur, amount: 0, count: 0 };
    o.amount += Number(r.amount) || 0; o.count++; m.set(k, o);
  }
  return [...m.values()].map(o => ({ ...o, amount: round6(o.amount) }))
    .sort((a, b) => CHANNEL_ORDER.indexOf(a.channel) - CHANNEL_ORDER.indexOf(b.channel) || a.currency.localeCompare(b.currency));
}

/** Dónde se añade crédito a la cuenta de OpenAI. */
export const OPENAI_BILLING_URL = 'https://platform.openai.com/settings/organization/billing/overview';

/** Dónde se añade crédito para usar Claude desde un programa (no es la suscripción de Claude). */
export const CLAUDE_BILLING_URL = 'https://platform.claude.com/settings/billing';

export type CreditProvider = 'openai' | 'claude';
const spentBy = (model: unknown): CreditProvider | '' => (/gemini/i.test(String(model ?? '')) ? '' : /claude/i.test(String(model ?? '')) ? 'claude' : 'openai');
export function openaiSpent(rows: Pick<CostRow, 'source' | 'model' | 'amount' | 'currency'>[]): number { return providerSpent(rows, 'openai'); }
/** Lo gastado en la cuenta de un proveedor (en dólares) según lo apuntado. Lo de la IA de apoyo de Google no cuenta en ninguno. */
export function providerSpent(rows: Pick<CostRow, 'source' | 'model' | 'amount' | 'currency'>[], provider: CreditProvider): number {
  let total = 0;
  for (const r of rows) {
    if (r.source !== 'ai' || String(r.currency ?? 'USD') !== 'USD' || spentBy(r.model) !== provider) continue;
    total += Number(r.amount) || 0;
  }
  return Math.round(total * 10000) / 10000;
}

/** Saldo estimado de la cuenta: lo que había en la cuenta el día anotado menos lo gastado desde entonces. */
export function creditBalance(amount: number, spent: number): number { return Math.round((amount - spent) * 100) / 100; }
