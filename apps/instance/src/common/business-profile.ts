import { BadRequestException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { SupabaseClient } from '@supabase/supabase-js';
import { AgentProduct, normalizeProducts } from '../modules/whatsapp/agent-products';
import { SavedRules, normalizeRules } from '../modules/whatsapp/agent-rules';

/**
 * Perfil del negocio: todo lo que distingue a una empresa de otra y que el programa NO debe llevar escrito
 * (quién firma, cuándo se da videollamada, de qué no se dan clases gratis, embudos comerciales…).
 * Se guarda en `tenants.business` (JSONB, migración 032). Si la columna no existe o está vacía se usan los
 * valores por defecto, pensados para un consultor o formador cualquiera.
 */
export interface CallCase {
  key: string; label: string; when: string;
  /** false = el agente deja de dar cita por este caso (se conserva en la lista). */
  active: boolean;
  /** Lo que hay que saber antes de reservar (claves de CALL_KNOW). */
  know: string[];
  /** Preguntas propias del negocio para este caso (máx. 5). */
  questions: string[];
  /** Condiciones que el programa envía tal cual, una vez, antes de reservar. */
  tell: string;
  /** Qué ofrecer si lo que busca no encaja. */
  fallback: string;
}
export interface AgentNote { id: string; text: string; active: boolean; at: string; }

/** Lo que un caso puede exigir saber antes de reservar: título para la pantalla, pregunta y campo de book_appointment. */
export const CALL_KNOW: Record<string, { title: string; ask: string; arg: string }> = {
  business: { title: 'Su empresa y a qué se dedica', ask: '¿Me dices el nombre de tu empresa y a qué os dedicáis?', arg: 'company' },
  need: { title: 'Qué necesita o qué quiere conseguir', ask: '¿Qué necesitas exactamente o qué te gustaría conseguir?', arg: 'need' },
  tools: { title: 'Cómo lo hacen hoy y qué herramientas usan', ask: '¿Cómo lo hacéis hoy y qué herramientas usáis?', arg: 'tools' },
  volume: { title: 'Cuántas personas son o qué volumen manejan', ask: '¿Cuántas personas sois o qué volumen manejáis?', arg: 'people' },
  urgency: { title: 'Para cuándo lo quiere', ask: '¿Para cuándo lo necesitarías?', arg: 'deadline' },
  budget: { title: 'Qué presupuesto maneja (se pregunta una vez)', ask: '¿Contáis con algún presupuesto orientativo?', arg: 'budget' },
};
const ALL_KNOW = Object.keys(CALL_KNOW);
export const MAX_CASE_QUESTIONS = 5;
export const MAX_AGENT_NOTES = 40;
export const MAX_NOTE_LENGTH = 400;
export interface LeadPipeline { key: string; label: string; tag: string; when: string; }
export interface BusinessProfile {
  /** Nombre de la persona que firma los correos y a quien «asiste» el agente. Vacío = el nombre de la empresa. */
  signer_name: string;
  /** A qué se dedica quien firma, en pocas palabras (para los borradores de correo). */
  signer_role: string;
  /** Foto en la firma de los correos (necesita la foto subida en Enlaces de WhatsApp). */
  show_photo: boolean;
  /** Dirección de la política de privacidad del negocio. Con ella, los enlaces de WhatsApp piden aceptarla. */
  privacy_url: string;
  /** Lo que el agente no debe explicar ni enseñar gratis (frase que sigue a «NO das clases ni explicaciones:»). */
  no_teach: string;
  /** Casos en los que el agente puede reservar una videollamada. */
  call_cases: CallCase[];
  /** Indicaciones del administrador: normas propias que el agente cumple (por debajo de las protecciones). */
  agent_notes: AgentNote[];
  /** Lo que ofrece el negocio y para quién: con esto el agente decide qué encaja. */
  products: AgentProduct[];
  /** Reglas del agente cambiadas por el administrador (las demás, las originales del programa). */
  rules: SavedRules;
  /** Llamada por teléfono en lugar de videollamada para concretar condiciones de una formación programada. */
  phone_call: { enabled: boolean; topics: string };
  /** Embudos comerciales (etiqueta de Systeme.io por embudo). Vacío = sin embudos. */
  pipelines: LeadPipeline[];
  default_pipeline: string;
}

export const BUSINESS_DEFAULTS: BusinessProfile = {
  signer_name: '',
  signer_role: '',
  show_photo: true,
  privacy_url: '',
  no_teach: 'no expliques la materia que enseñamos ni cómo se hace el trabajo que ofrecemos, no enseñes a usar herramientas',
  call_cases: [
    { key: 'formacion_empresa', label: 'Formación para el equipo de una empresa', when: 'una empresa que quiere formación para su equipo', active: true, know: ALL_KNOW, questions: [], tell: '', fallback: '' },
    { key: 'proyecto', label: 'Consultoría o proyecto a medida', when: 'una empresa o profesional que quiere consultoría o un proyecto a medida', active: true, know: ALL_KNOW, questions: [], tell: '', fallback: '' },
    { key: 'colaboracion', label: 'Colaboración con un centro u otra empresa', when: 'un centro de formación, academia o empresa que quiere que colaboremos con ellos', active: true, know: ALL_KNOW, questions: [], tell: '', fallback: '' },
  ],
  phone_call: { enabled: true, topics: 'el precio, la forma de pago o las condiciones' },
  agent_notes: [],
  products: [],
  rules: {},
  pipelines: [],
  default_pipeline: '',
};

const text = (v: any, max: number) => String(v ?? '').replace(/[`$\\]/g, '').trim().slice(0, max);
// eslint-disable-next-line no-control-regex
const line = (v: any, max: number) => String(v ?? '').replace(/\s+/g, ' ').replace(/[\u0000-\u001f\u007f`$\\]/g, '').trim().slice(0, max);
const slug = (v: any) => String(v ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

/** Limpia lo que llega de pantalla o de la base de datos y completa con los valores por defecto. */
export function normalizeBusiness(raw: any): BusinessProfile {
  const r = raw && typeof raw === 'object' ? raw : {};
  const cases: CallCase[] = (Array.isArray(r.call_cases) ? r.call_cases : [])
    .map((c: any) => ({
      key: slug(c?.key || c?.label), label: text(c?.label, 80), when: text(c?.when || c?.label, 400),
      // Un caso guardado antes de existir estos campos sigue valiendo: activo y sin exigir nada más.
      active: c?.active !== false,
      know: [...new Set((Array.isArray(c?.know) ? c.know : []).map((k: any) => String(k)).filter((k: string) => k in CALL_KNOW))] as string[],
      questions: (Array.isArray(c?.questions) ? c.questions : []).map((q: any) => line(q, 200)).filter(Boolean).slice(0, MAX_CASE_QUESTIONS),
      tell: text(c?.tell, 900), fallback: text(c?.fallback, 400),
    }))
    .filter((c: CallCase) => c.key && c.label).slice(0, 8);
  const seen = new Set<string>();
  const notes: AgentNote[] = (Array.isArray(r.agent_notes) ? r.agent_notes : [])
    .map((n: any) => {
      let id = /^[a-z0-9]{6,20}$/.test(String(n?.id ?? '')) ? String(n.id) : randomBytes(5).toString('hex');
      while (seen.has(id)) id = randomBytes(5).toString('hex');
      seen.add(id);
      return { id, text: line(n?.text, MAX_NOTE_LENGTH), active: n?.active !== false, at: /^\d{4}-\d{2}-\d{2}T/.test(String(n?.at ?? '')) ? String(n.at) : new Date().toISOString() };
    })
    .filter((n: AgentNote) => n.text.length >= 5).slice(0, MAX_AGENT_NOTES);
  const pipelines: LeadPipeline[] = (Array.isArray(r.pipelines) ? r.pipelines : [])
    .map((p: any) => ({ key: slug(p?.key || p?.label), label: text(p?.label || p?.key, 60), tag: text(p?.tag, 60), when: text(p?.when, 240) }))
    .filter((p: LeadPipeline) => p.key).slice(0, 12);
  const def = slug(r.default_pipeline);
  return {
    signer_name: text(r.signer_name, 80),
    signer_role: text(r.signer_role, 160),
    show_photo: r.show_photo === undefined ? BUSINESS_DEFAULTS.show_photo : !!r.show_photo,
    privacy_url: /^https:\/\/[^\s<>"'`]+$/i.test(String(r.privacy_url ?? '').trim()) ? String(r.privacy_url).trim().slice(0, 300) : '',
    no_teach: text(r.no_teach, 400) || BUSINESS_DEFAULTS.no_teach,
    call_cases: Array.isArray(r.call_cases) ? cases : BUSINESS_DEFAULTS.call_cases,
    agent_notes: notes,
    products: normalizeProducts(r.products),
    rules: normalizeRules(r.rules),
    phone_call: {
      enabled: r.phone_call?.enabled === undefined ? BUSINESS_DEFAULTS.phone_call.enabled : !!r.phone_call.enabled,
      topics: text(r.phone_call?.topics, 240) || BUSINESS_DEFAULTS.phone_call.topics,
    },
    pipelines,
    default_pipeline: pipelines.some(p => p.key === def) ? def : (pipelines[pipelines.length - 1]?.key ?? ''),
  };
}

/** Casos en vigor (los desactivados no dan cita). */
export function activeCases(biz: BusinessProfile): CallCase[] { return biz.call_cases.filter(c => c.active !== false); }

/** Bloque para el agente con las indicaciones activas del administrador. Pura (probada). */
export function notesBlock(notes: AgentNote[]): string {
  const on = (notes ?? []).filter(n => n.active);
  if (!on.length) return '';
  return `\nINDICACIONES DEL ADMINISTRADOR (normas propias de este negocio; cúmplelas siempre que no choquen con las reglas de protección que vienen después ni con las comprobaciones del programa, que mandan sobre ellas):\n${on.map(n => `- ${n.text}`).join('\n')}`;
}

/** Embudo que corresponde a una clave; si no hay embudos, uno genérico con la etiqueta general de Systeme.io. */
export function pickPipeline(biz: BusinessProfile, key?: string): LeadPipeline {
  return biz.pipelines.find(p => p.key === key)
    ?? biz.pipelines.find(p => p.key === biz.default_pipeline)
    ?? { key: 'general', label: 'General', tag: process.env.SYSTEME_IO_LEAD_TAG ?? '', when: '' };
}

/** Nombre con el que el agente y los mensajes se refieren a quien atiende: «Marta» o, sin persona, «un responsable». */
export function signerFirst(biz: BusinessProfile): string {
  return biz.signer_name.split(/\s+/)[0] || 'un responsable';
}

const cache = new Map<string, { at: number; value: BusinessProfile & { company: string } }>();
export function clearBusinessCache() { cache.clear(); }

/** Perfil del negocio de un tenant (o del único que hay si no se indica), con caché de un minuto. */
export async function loadBusiness(sb: SupabaseClient, tenantId?: string): Promise<BusinessProfile & { company: string }> {
  const k = tenantId ?? '*';
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < 60000) return hit.value;
  let row: any = null;
  try {
    const q = sb.from('tenants').select('*');
    const { data } = tenantId ? await q.eq('id', tenantId).maybeSingle() : await q.limit(1).maybeSingle();
    row = data;
  } catch { /* sin base de datos: valores por defecto */ }
  const value = { ...normalizeBusiness(row?.business), company: String(row?.name ?? '') };
  cache.set(k, { at: Date.now(), value });
  return value;
}

/** Guarda una parte del perfil del negocio sin tocar el resto. */
export async function saveBusinessPatch(sb: SupabaseClient, tenantId: string, patch: Partial<Record<keyof BusinessProfile, any>>): Promise<BusinessProfile> {
  const { data, error: readError } = await sb.from('tenants').select('business').eq('id', tenantId).maybeSingle();
  if (readError) throw new BadRequestException('Falta preparar la base de datos para guardar el perfil del negocio (columna «business»).');
  const profile = normalizeBusiness({ ...(((data as any)?.business ?? {}) as Record<string, any>), ...patch });
  const { error } = await sb.from('tenants').update({ business: profile }).eq('id', tenantId);
  if (error) throw new BadRequestException(error.message);
  clearBusinessCache();
  return profile;
}
