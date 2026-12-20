import { cleanSequence, type Sequence } from './sequence.util';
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
export interface AssistantState { brief?: Brief; analysis?: Analysis; draft?: Draft; saved?: SavedCampaign[] }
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

/**
 * Revisa el borrador que propone el modelo. Devuelve el borrador limpio o el texto del problema, para que lo corrija.
 * Sin las cuatro miradas del consejo no hay borrador: ningún mensaje se redacta sin pasar antes por él.
 */
export function checkDraft(dto: any, brief: Brief | undefined, analysis: Analysis | undefined): { draft: Draft } | { error: string } {
  if (briefMissing(brief).length) return { error: `Antes de escribir falta preguntar: ${briefMissing(brief).join('; ')}.` };
  if (!analysis?.leads.length) return { error: 'Antes de escribir hay que analizar las webs de los negocios de la búsqueda.' };
  const c = dto?.consejo ?? {};
  const council: Council = {
    schwartz: text(c.schwartz, 600), handley: text(c.handley, 600), godin: text(c.godin, 600), halbert: text(c.halbert, 600),
    guidelines: (Array.isArray(c.pautas) ? c.pautas : []).map((p: unknown) => line(p, 240)).filter(Boolean).slice(0, 8),
  };
  for (const k of ['schwartz', 'handley', 'godin', 'halbert'] as const) if (council[k].length < 40) return { error: `Falta el criterio de ${k} en el consejo (al menos una frase completa con lo que pide para ESTA campaña).` };
  if (council.guidelines.length < 3) return { error: 'El consejo tiene que cerrar con al menos tres pautas de escritura.' };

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
