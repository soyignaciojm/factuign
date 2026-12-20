import { cleanSequence, type Sequence, type SeqStep } from './sequence.util';
import { SEGMENTS, type SegmentKey } from './web-signals.util';

/** Lo que el asistente de campañas va sabiendo. Lo guarda la pantalla y lo devuelve en cada mensaje: el servidor no recuerda nada. */
export interface Brief {
  product_id?: string; product_name?: string;
  business_type?: string; zone?: string; search_id?: string; search_name?: string;
  link?: string; link_text?: string;
  intro?: string;      // cómo se presenta quien firma
  truths?: string;     // lo que se puede decir porque es verdad
  avoid?: string;      // lo que no se dice
}
export interface AnalysedLead { id: string; name: string; city: string; segment: SegmentKey; detail: string; has_email: boolean; stage: string; in_campaign: boolean; /** Por qué no se le escribe aunque tenga correo: está en no molestar o ya respondió. */ blocked?: string }
export interface Analysis { search_id: string; search_name: string; at: string; leads: AnalysedLead[] }
export interface Council { schwartz: string; handley: string; godin: string; halbert: string; guidelines: string[] }
export interface DraftCampaign { segments: SegmentKey[]; name: string; subject: string; body: string }
export interface DraftCommon { wait_days: number; subject: string; body: string }
export interface Draft { council: Council; campaigns: DraftCampaign[]; common: DraftCommon[]; shown?: boolean }
export interface AssistantState { brief?: Brief; analysis?: Analysis; draft?: Draft; saved?: SavedCampaign[]; results?: Results; review?: Review }
/** Cómo van las campañas de la búsqueda, tal como se le enseñó (solo para la pantalla: el servidor lo vuelve a calcular). */
export interface ResultRow { id: string; name: string; emailed: number; clicked: number; replied: number; unsubscribed: number; reply_rate: number | null; enough: boolean; missing: number }
export interface Results { at: string; text: string; min_sample: number; campaigns: ResultRow[] }
/** Cambio propuesto a los mensajes de UNA campaña en marcha, pendiente del visto bueno. */
export interface ReviewChange { n: number; before: { subject: string; body: string }; after: { subject: string; body: string }; /** Negocios en marcha a los que todavía no les ha salido este correo: los que recibirían el texto nuevo. */ reach?: number }
export interface Review { seq_id: string; name: string; reason: string; enough: boolean; council: Council; changes: ReviewChange[]; shown?: boolean }
export interface SavedCampaign { id: string; name: string; leads: number; to?: string[]; excluded?: { name: string; reason: string }[] }

const line = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const text = (v: unknown, max: number) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);

/** Solo vale como «sí, guárdalo» un mensaje corto y afirmativo, sin peros. */
export function approves(message: unknown): boolean {
  const t = String(message ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 80) return false;
  if (/\b(no|pero|cambia|cambiar|quita|quitar|espera|antes|todavia|aun|salvo|excepto|menos)\b/.test(t)) return false;
  return /^(si|vale|ok|okey|de acuerdo|adelante|perfecto|hecho|correcto|aprobado|apruebo|guardalas?|guardalo|guarda|dale|venga)\b/.test(t);
}

export function cleanBrief(prev: Brief | undefined, dto: any): Brief {
  const out: Brief = { ...(prev ?? {}) };
  const set = (k: keyof Brief, max: number, multi = false) => { if (dto?.[k] !== undefined && dto[k] !== null && String(dto[k]).trim()) out[k] = multi ? text(dto[k], max) : line(dto[k], max); };
  set('product_id', 60); set('product_name', 80); set('business_type', 160); set('zone', 120); set('search_id', 40); set('search_name', 120);
  set('link', 500); set('link_text', 60); set('intro', 200); set('truths', 800, true); set('avoid', 600, true);
  if (out.link && !/^https:\/\/[^\s<>"']+$/i.test(out.link)) delete out.link;
  return out;
}

/** Lo que falta por preguntar antes de escribir nada. */
export function briefMissing(b: Brief | undefined): string[] {
  const m: string[] = [];
  if (!b?.product_name) m.push('qué se ofrece');
  if (!b?.search_id) m.push('a qué negocios (qué búsqueda)');
  if (!b?.link) m.push('a dónde lleva el botón del correo');
  if (!b?.intro) m.push('cómo te presentas');
  if (!b?.truths) m.push('qué se puede decir que sea verdad (clientes o casos reales)');
  if (!b?.avoid) m.push('si hay algo que no quiera que se diga');
  return m;
}

/** Negocios de un grupo a los que se podría escribir: con correo, abiertos y sin otra campaña en marcha. */
export const reachable = (a: Analysis | undefined, segs: SegmentKey[]) => (a?.leads ?? []).filter(l => segs.includes(l.segment) && l.has_email && !l.in_campaign && !l.blocked && !['cita', 'no_interesado', 'descartado'].includes(l.stage));

/** El consejo de expertos, completo o nada: cuatro miradas y al menos tres pautas. */
export function checkCouncil(c: any): { council: Council } | { error: string } {
  const council: Council = {
    schwartz: text(c?.schwartz, 600), handley: text(c?.handley, 600), godin: text(c?.godin, 600), halbert: text(c?.halbert, 600),
    guidelines: (Array.isArray(c?.pautas) ? c.pautas : []).map((p: unknown) => line(p, 240)).filter(Boolean).slice(0, 8),
  };
  for (const k of ['schwartz', 'handley', 'godin', 'halbert'] as const) if (council[k].length < 40) return { error: `Falta el criterio de ${k} en el consejo (al menos una frase completa con lo que pide para ESTA campaña).` };
  if (council.guidelines.length < 3) return { error: 'El consejo tiene que cerrar con al menos tres pautas de escritura.' };
  return { council };
}

/**
 * Revisa los cambios que el modelo propone para una campaña que ya existe. Solo se tocan el asunto y el texto de
 * correos que ya están en ella (no se añaden ni se quitan mensajes ni se cambian las esperas) y, como todo
 * texto, pasa antes por el consejo. Devuelve los cambios limpios y los mensajes tal como quedarían.
 */
export function checkReview(dto: any, seq: { id: string; name: string; sequence: Sequence }, enough: boolean): { review: Review; steps: SeqStep[] } | { error: string } {
  const cc = checkCouncil(dto?.consejo);
  if ('error' in cc) return cc;
  const reason = text(dto?.motivo, 600);
  if (reason.length < 20) return { error: 'Falta el motivo del cambio: qué has visto y qué esperas mejorar, en una o dos frases.' };
  const raw: any[] = Array.isArray(dto?.mensajes) ? dto.mensajes : [];
  if (!raw.length) return { error: 'No has indicado qué mensaje cambia.' };
  const steps = seq.sequence.steps.map(s => ({ ...s }));
  const changes: ReviewChange[] = [];
  for (const r of raw) {
    const n = Math.round(Number(r?.numero));
    const st = steps[n - 1];
    if (!st) return { error: `La campaña «${seq.name}» no tiene mensaje ${r?.numero}: tiene ${steps.length}.` };
    if (st.channel !== 'email') return { error: `El mensaje ${n} es una plantilla de WhatsApp: su texto lo aprueba Meta y aquí no se cambia.` };
    if (changes.some(c => c.n === n)) return { error: `El mensaje ${n} está dos veces.` };
    const after = { subject: line(r?.asunto, 150) || st.subject, body: text(r?.cuerpo, 3000) || st.body };
    if (after.subject === st.subject && after.body === st.body) continue;
    changes.push({ n, before: { subject: st.subject, body: st.body }, after });
    st.subject = after.subject; st.body = after.body;
  }
  if (!changes.length) return { error: 'Los textos que propones son iguales a los que ya tiene la campaña.' };
  let clean: Sequence;
  try { clean = cleanSequence({ ...seq.sequence, steps }, seq.sequence); } catch (e: any) { return { error: String(e?.message ?? 'textos no válidos') }; }
  return { review: { seq_id: seq.id, name: seq.name, reason, enough, council: cc.council, changes: changes.sort((a, b) => a.n - b.n) }, steps: clean.steps };
}

/**
 * Revisa el borrador que propone el modelo. Devuelve el borrador limpio o el texto del problema, para que lo corrija.
 * Sin las cuatro miradas del consejo no hay borrador: ningún mensaje se redacta sin pasar antes por él.
 */
export function checkDraft(dto: any, brief: Brief | undefined, analysis: Analysis | undefined): { draft: Draft } | { error: string } {
  if (briefMissing(brief).length) return { error: `Antes de escribir falta preguntar: ${briefMissing(brief).join('; ')}.` };
  if (!analysis?.leads.length) return { error: 'Antes de escribir hay que analizar las webs de los negocios de la búsqueda.' };
  const cc = checkCouncil(dto?.consejo);
  if ('error' in cc) return cc;
  const council = cc.council;

  const rawCamps: any[] = Array.isArray(dto?.campanas) ? dto.campanas : [];
  if (!rawCamps.length) return { error: 'No hay ninguna campaña en el borrador.' };
  if (rawCamps.length > 6) return { error: 'Como mucho 6 campañas.' };
  const common: DraftCommon[] = (Array.isArray(dto?.comunes) ? dto.comunes : []).slice(0, 5).map((s: any) => ({ wait_days: Math.max(1, Math.min(30, Math.round(Number(s?.espera_dias) || 3))), subject: line(s?.asunto, 150), body: text(s?.cuerpo, 3000) }));
  const used = new Set<string>();
  const campaigns: DraftCampaign[] = [];
  for (const r of rawCamps) {
    const segments = [...new Set<string>((Array.isArray(r?.segmentos) ? r.segmentos : []).map((s: unknown) => String(s)))].filter((s): s is SegmentKey => s in SEGMENTS);
    if (!segments.length) return { error: `La campaña «${line(r?.nombre, 60)}» no indica a qué grupo va (segmentos válidos: ${Object.keys(SEGMENTS).join(', ')}).` };
    for (const s of segments) { if (used.has(s)) return { error: `El grupo ${s} está en dos campañas: cada grupo, en una sola.` }; used.add(s); }
    if (segments.some(s => s === 'revisar' || s === 'chat_automatico')) return { error: 'A los negocios sin web leída o con chat automático no se les prepara campaña: hay que revisarlos a mano antes.' };
    if (!reachable(analysis, segments).length) return { error: `En el grupo ${segments.join('+')} no hay ningún negocio al que se pueda escribir: no hace falta campaña para él.` };
    const camp: DraftCampaign = { segments, name: line(r?.nombre, 80), subject: line(r?.asunto, 150), body: text(r?.cuerpo, 3000) };
    if (camp.name.length < 2) return { error: 'Cada campaña necesita un nombre.' };
    try { toSequence(camp, common, brief!); } catch (e: any) { return { error: `Campaña «${camp.name}»: ${e.message}` }; }
    campaigns.push(camp);
  }
  return { draft: { council, campaigns, common } };
}

/** El borrador de una campaña, en la forma en que se guarda. Lanza Error con un texto que se puede enseñar. */
export function toSequence(c: DraftCampaign, common: DraftCommon[], brief: Brief, productInfo = ''): Sequence & { audience?: unknown } {
  return cleanSequence({
    link: brief.link, link_text: brief.link_text || 'Ver cómo funciona', daily_limit: 20,
    product: brief.product_name ?? '', product_info: productInfo,
    steps: [
      { channel: 'email', wait_days: 0, when: 'siempre', subject: c.subject, body: c.body },
      ...common.map(s => ({ channel: 'email', wait_days: s.wait_days, when: 'siempre', subject: s.subject, body: s.body })),
    ],
  }, null);
}

/** Por qué no se le puede escribir a un negocio, en llano; '' si se puede. */
export function whyNot(l: AnalysedLead): string {
  return l.blocked ? l.blocked : l.in_campaign ? 'ya está en otra campaña' : !l.has_email ? 'sin correo' : ['cita', 'no_interesado', 'descartado'].includes(l.stage) ? 'cerrado' : '';
}

/** Resumen de los grupos para el modelo y para la pantalla. */
export function segmentSummary(a: Analysis) {
  return (Object.keys(SEGMENTS) as SegmentKey[]).map(key => {
    const all = a.leads.filter(l => l.segment === key);
    return { key, letter: SEGMENTS[key].letter, label: SEGMENTS[key].label, pain: SEGMENTS[key].pain, total: all.length, reachable: reachable(a, [key]).length,
      leads: all.map(l => ({ id: l.id, name: l.name, detail: l.detail, has_email: l.has_email, stage: l.stage, in_campaign: l.in_campaign, blocked: l.blocked ?? '' })) };
  }).filter(s => s.total);
}
