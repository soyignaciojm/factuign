/**
 * Resultados de una campaña: objetivo, conversión, coste y los datos agregados que se mandan al modelo
 * para pedirle recomendaciones. Todo son funciones sin estado: no tocan la base de datos ni la red.
 */

/** Mínimo de personas en la campaña para que el análisis tenga sentido estadístico. */
export const MIN_PEOPLE_FOR_ANALYSIS = 50;
/** Mismo modelo que usa el resto del programa para tareas estructuradas. */
export const ANALYSIS_MODEL = 'gpt-4o-mini';

export type GoalType = 'purchase' | 'booking' | 'reply' | 'manual';
export type ConversionSource = 'systeme' | 'agenda' | 'reply' | 'manual';
export interface Goal { type: GoalType; label: string; value: number | null; }
export const GOAL_LABELS: Record<GoalType, string> = { purchase: 'Compra', booking: 'Reserva de cita', reply: 'Respuesta', manual: 'Cierre marcado a mano' };

/**
 * Un mensaje de pago de la campaña (plantilla enviada fuera de la ventana de 24 h).
 * `real` llega de YCloud (`totalPrice` del aviso `whatsapp.message.updated` en estado delivered/read);
 * mientras no llega, el coste de ese mensaje es una estimación.
 */
export interface Charge { id: string; step: number; at: string; real?: number | null; cur?: string; type?: string; cat?: string; failed?: boolean; }

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

/** Importe escrito de cualquier manera («1.234,50 €», «490», 49.9) → número; null si no es un importe válido. */
export function toAmount(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 && v < 1e9 ? round(v, 2) : null;
  if (typeof v !== 'string') return null;
  let s = v.replace(/[^\d.,-]/g, '');
  if (!/\d/.test(s) || s.startsWith('-')) return null;
  const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (comma >= 0) s = /,\d{3}$/.test(s) && s.indexOf(',') !== comma ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (dot >= 0 && s.indexOf('.') !== dot) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n < 1e9 ? round(n, 2) : null;
}

const AMOUNT_KEYS = ['amount', 'price', 'total', 'importe', 'value', 'precio', 'conversion_value'];
/** Importe de un aviso de conversión: se busca en los mismos sitios donde `parseLead` busca a la persona. */
export function parseAmount(body: any): number | null {
  const places = [body, body?.data, body?.data?.contact, body?.contact, body?.lead, body?.order, body?.data?.order].filter(p => p && typeof p === 'object');
  for (const p of places) for (const k of AMOUNT_KEYS) {
    const n = toAmount(p[k]);
    if (n !== null) return n;
  }
  return null;
}

export function normalizeGoal(raw: any): Goal {
  const type: GoalType = (['purchase', 'booking', 'reply', 'manual'] as const).includes(raw?.type) ? raw.type : 'purchase';
  const label = String(raw?.label ?? '').trim().slice(0, 60) || GOAL_LABELS[type];
  return { type, label, value: toAmount(raw?.value) };
}
export const normalizeCurrency = (raw: unknown) => { const c = String(raw ?? '').trim().toUpperCase(); return /^[A-Z]{3}$/.test(c) ? c : 'EUR'; };

const charges = (row: any): Charge[] => (Array.isArray(row?.charges) ? row.charges : []).filter((c: any) => c && !c.failed);

export interface CostSummary {
  /** Mensajes de pago enviados (plantillas fuera de la ventana de 24 h). */
  paid_messages: number;
  /** null = hay mensajes de pago pero ni coste real ni precio por mensaje con el que estimar. */
  cost: number | null;
  currency: string;
  /** `real`: todo confirmado por YCloud. `estimated`: todo estimado. `mixed`: parte y parte. `none`: no hay mensajes de pago. `unknown`: sin datos para calcularlo. */
  basis: 'real' | 'estimated' | 'mixed' | 'none' | 'unknown';
  estimated: boolean;
  real_messages: number;
}

/**
 * Coste de un conjunto de personas. Los mensajes con coste real de YCloud cuentan por ese importe; los demás,
 * por el precio por mensaje de la campaña (o, si YCloud cobra en otra moneda, por la media de los reales).
 */
export function costOf(rows: any[], camp: { cost_per_message?: any; currency?: any }): CostSummary {
  const all = rows.flatMap(charges);
  const campCur = normalizeCurrency(camp?.currency);
  const cpm = num(camp?.cost_per_message);
  if (!all.length) return { paid_messages: 0, cost: 0, currency: campCur, basis: 'none', estimated: false, real_messages: 0 };
  const reals = all.filter(c => typeof c.real === 'number' && Number.isFinite(c.real));
  const pending = all.length - reals.length;
  if (!reals.length) {
    return cpm === null
      ? { paid_messages: all.length, cost: null, currency: campCur, basis: 'unknown', estimated: true, real_messages: 0 }
      : { paid_messages: all.length, cost: round(all.length * cpm), currency: campCur, basis: 'estimated', estimated: true, real_messages: 0 };
  }
  const realCur = normalizeCurrency(reals.find(c => c.cur)?.cur ?? campCur);
  const sum = reals.reduce((a, c) => a + (c.real as number), 0);
  const each = realCur === campCur && cpm !== null ? cpm : sum / reals.length;
  return { paid_messages: all.length, cost: round(sum + pending * each), currency: realCur, basis: pending ? 'mixed' : 'real', estimated: pending > 0, real_messages: reals.length };
}

/** Lo gastado, en la moneda de la campaña, para compararlo con el tope. null = no se puede comparar. */
export function spentForBudget(rows: any[], camp: { cost_per_message?: any; currency?: any }): number | null {
  const c = costOf(rows, camp);
  if (c.cost !== null && c.currency === normalizeCurrency(camp?.currency)) return c.cost;
  const cpm = num(camp?.cost_per_message);
  return cpm === null ? null : round(c.paid_messages * cpm);
}

export interface CampaignResults {
  /** false = falta la migración 035: no hay datos de conversión ni de coste. */
  ready: boolean;
  goal: Goal;
  currency: string;
  people: number;
  converted: number;
  /** Proporción 0–1; null si no ha entrado nadie. */
  rate: number | null;
  revenue: number;
  paid_messages: number;
  cost: number | null;
  cost_currency: string;
  cost_estimated: boolean;
  cost_basis: CostSummary['basis'];
  cost_per_lead: number | null;
  cost_per_conversion: number | null;
  /** Ingresos − coste. null si no hay ingresos, no hay coste o están en monedas distintas. */
  profit: number | null;
  /** Ingresos ÷ coste (cuántas veces se recupera lo gastado). */
  roi: number | null;
  currency_mismatch: boolean;
  avg_hours_to_convert: number | null;
  by_source: Record<string, number>;
  cost_per_message: number | null;
  budget_limit: number | null;
  budget_spent: number | null;
  paused_reason: string | null;
}

export function computeResults(camp: any, rows: any[], ready = true): CampaignResults {
  const goal = normalizeGoal(camp?.goal);
  const currency = normalizeCurrency(camp?.currency);
  const people = rows.length;
  const base: CampaignResults = {
    ready, goal, currency, people, converted: 0, rate: null, revenue: 0, paid_messages: 0, cost: null, cost_currency: currency, cost_estimated: false, cost_basis: 'unknown',
    cost_per_lead: null, cost_per_conversion: null, profit: null, roi: null, currency_mismatch: false, avg_hours_to_convert: null, by_source: {},
    cost_per_message: num(camp?.cost_per_message), budget_limit: num(camp?.budget_limit), budget_spent: null, paused_reason: camp?.paused_reason ? String(camp.paused_reason) : null,
  };
  if (!ready) return base;
  const won = rows.filter(r => r.converted_at);
  const revenue = round(won.reduce((a, r) => a + (num(r.conversion_value) ?? 0), 0), 2);
  const cost = costOf(rows, camp);
  const same = cost.currency === currency;
  const times = won.map(r => Date.parse(r.converted_at) - Date.parse(r.created_at)).filter(ms => Number.isFinite(ms) && ms >= 0);
  const by_source: Record<string, number> = {};
  for (const r of won) by_source[r.conversion_source || 'manual'] = (by_source[r.conversion_source || 'manual'] ?? 0) + 1;
  const hasCost = cost.cost !== null;
  const profit = hasCost && same && revenue > 0 ? round(revenue - (cost.cost as number), 2) : null;
  return {
    ...base,
    converted: won.length,
    rate: people ? won.length / people : null,
    revenue,
    paid_messages: cost.paid_messages,
    cost: cost.cost, cost_currency: cost.currency, cost_estimated: cost.estimated, cost_basis: cost.basis,
    cost_per_lead: hasCost && people ? round((cost.cost as number) / people) : null,
    cost_per_conversion: hasCost && won.length ? round((cost.cost as number) / won.length) : null,
    profit,
    roi: profit !== null && (cost.cost as number) > 0 ? round(revenue / (cost.cost as number), 2) : null,
    currency_mismatch: !same && revenue > 0,
    avg_hours_to_convert: times.length ? round(times.reduce((a, b) => a + b, 0) / times.length / 3600000, 1) : null,
    by_source,
    budget_spent: spentForBudget(rows, camp),
  };
}

/** Cuánto se espera antes de un mensaje, en palabras. */
export function waitLabel(step: any, i: number): string {
  const w = step?.when ?? {};
  if (w.mode === 'date') return `el ${w.date || '(sin fecha)'} a las ${w.time}`;
  if (w.mode === 'day') return w.day ? `${w.day} día(s) después de entrar, a las ${w.time}` : `el día que entra, a las ${w.time}`;
  const m = Number(w.minutes) || 0;
  if (!m) return i === 0 ? 'nada más entrar' : 'justo después del anterior';
  const t = m % 1440 === 0 ? `${m / 1440} día(s)` : m % 60 === 0 ? `${m / 60} h` : `${m} min`;
  return `${t} después ${i === 0 ? 'de entrar' : 'del anterior'}`;
}

/** Número (desde 1) del último mensaje que la persona había recibido en un instante; 0 = ninguno todavía. */
function lastStepAt(row: any, iso: string | null | undefined): number {
  const t = Date.parse(String(iso ?? ''));
  const log: any[] = Array.isArray(row.log) ? row.log : [];
  const before = log.filter(l => Number.isFinite(Date.parse(l.at)) && Date.parse(l.at) <= t).map(l => Number(l.step) || 0);
  if (before.length) return Math.max(...before);
  return row.status === 'waiting' ? (row.step ?? 0) + 1 : (row.step ?? 0);
}

/** Embudo mensaje a mensaje: a cuántas personas llegó y qué pasó después de cada uno. */
export function stepStats(camp: any, rows: any[]) {
  const steps: any[] = camp?.steps ?? [];
  const after = (field: string) => { const out = new Array(steps.length + 1).fill(0); for (const r of rows) if (r[field]) out[Math.min(lastStepAt(r, r[field]), steps.length)]++; return out; };
  const clicked = after('clicked_at'), replied = after('replied_at'), converted = after('converted_at');
  return steps.map((s, i) => {
    const reached = rows.filter(r => r.step > i || (r.step === i && r.status === 'waiting')).length;
    return {
      n: i + 1, id: String(s.id ?? ''), wait: waitLabel(s, i), text: String(s.text ?? ''), media: s.media_type || 'texto', buttons: (s.buttons ?? []) as string[],
      reached, reached_pct: rows.length ? Math.round((reached / rows.length) * 1000) / 10 : null,
      clicked_after: clicked[i + 1], replied_after: replied[i + 1], converted_after: converted[i + 1],
      left_after: rows.filter(r => r.status === 'stopped' && r.step === i + 1).length,
      paid_sends: rows.flatMap(charges).filter(c => c.step === i + 1).length,
    };
  });
}

/**
 * Lo que se envía al modelo: SOLO cifras agregadas y el contenido de los mensajes de la campaña.
 * No viaja ningún nombre, teléfono, correo ni texto de conversaciones.
 */
export function analysisInput(camp: any, rows: any[]) {
  const r = computeResults(camp, rows, true);
  const entry = camp?.entry ?? {};
  return {
    campaign: {
      goal: { type: r.goal.type, label: r.goal.label, default_value: r.goal.value },
      status: camp?.status ?? 'draft',
      entry: [entry.webhook !== false ? 'formulario externo' : '', entry.direct ? 'primer mensaje' : '', entry.keyword ? 'palabra clave' : '', entry.link_slug ? 'enlace de WhatsApp' : ''].filter(Boolean),
      stops_on_reply: !!camp?.stop_on_reply,
      agent_replies: camp?.agent_replies !== false,
    },
    totals: {
      people: r.people, converted: r.converted, conversion_pct: r.rate === null ? null : Math.round(r.rate * 1000) / 10,
      clicked: rows.filter(x => x.clicked_at).length, replied: rows.filter(x => x.replied_at).length,
      finished: rows.filter(x => x.status === 'done').length, stopped: rows.filter(x => x.status === 'stopped').length, failed: rows.filter(x => x.status === 'failed').length,
      conversions_by_source: r.by_source, revenue: r.revenue, currency: r.currency,
      paid_messages: r.paid_messages, cost: r.cost, cost_currency: r.cost_currency, cost_is_estimated: r.cost_estimated,
      cost_per_person: r.cost_per_lead, cost_per_conversion: r.cost_per_conversion, profit: r.profit, avg_hours_to_convert: r.avg_hours_to_convert,
    },
    messages: stepStats(camp, rows),
  };
}

export interface Recommendation { step: number | null; step_id: string; problem: string; evidence: string; change: string; alt_text: string; }
export interface Analysis { summary: string; recommendations: Recommendation[]; people: number; model: string; at: string; }

/** Esquema de salida que se le exige al modelo. */
export const ANALYSIS_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['summary', 'recommendations'],
  properties: {
    summary: { type: 'string', description: 'Dos o tres frases: cómo va la campaña y dónde se pierde más gente.' },
    recommendations: {
      type: 'array', description: 'De 1 a 6 recomendaciones, de mayor a menor impacto.',
      items: {
        type: 'object', additionalProperties: false, required: ['message', 'problem', 'evidence', 'change', 'alt_text'],
        properties: {
          message: { type: 'integer', description: 'Número del mensaje al que afecta (campo n). 0 si afecta a toda la campaña.' },
          problem: { type: 'string', description: 'Problema detectado, en una frase.' },
          evidence: { type: 'string', description: 'El dato concreto de los facilitados que lo apoya.' },
          change: { type: 'string', description: 'Cambio que se propone.' },
          alt_text: { type: 'string', description: 'Texto alternativo completo para ese mensaje, listo para usar, conservando las variables {{…}} y los enlaces del original. Cadena vacía si el cambio no es de texto.' },
        },
      },
    },
  },
} as const;

/** Limpia lo que devuelve el modelo: tipos, longitudes y mensajes que existan de verdad. */
export function cleanAnalysis(raw: any, steps: any[], people: number, now = new Date()): Analysis {
  const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
  const recommendations: Recommendation[] = (Array.isArray(raw?.recommendations) ? raw.recommendations : []).slice(0, 8).map((x: any) => {
    const n = Math.round(Number(x?.message ?? x?.step) || 0);
    const step = n >= 1 && n <= steps.length ? n : null;
    return { step, step_id: step ? String(steps[step - 1]?.id ?? '') : '', problem: text(x?.problem, 400), evidence: text(x?.evidence, 400), change: text(x?.change, 600), alt_text: step ? text(x?.alt_text, 1000) : '' };
  }).filter((x: Recommendation) => x.problem || x.change);
  return { summary: text(raw?.summary, 1200), recommendations, people, model: ANALYSIS_MODEL, at: now.toISOString() };
}
