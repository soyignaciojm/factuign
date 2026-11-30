import { SupabaseClient } from '@supabase/supabase-js';

/**
 * Perfil del negocio: todo lo que distingue a una empresa de otra y que el programa NO debe llevar escrito
 * (quién firma, cuándo se da videollamada, de qué no se dan clases gratis, embudos comerciales…).
 * Se guarda en `tenants.business` (JSONB, migración 032). Si la columna no existe o está vacía se usan los
 * valores por defecto, pensados para un consultor o formador cualquiera.
 */
export interface CallCase { key: string; label: string; when: string; }
export interface LeadPipeline { key: string; label: string; tag: string; when: string; }
export interface BusinessProfile {
  /** Nombre de la persona que firma los correos y a quien «asiste» el agente. Vacío = el nombre de la empresa. */
  signer_name: string;
  /** A qué se dedica quien firma, en pocas palabras (para los borradores de correo). */
  signer_role: string;
  /** Foto en la firma de los correos (necesita la foto subida en Enlaces de WhatsApp). */
  show_photo: boolean;
  /** Lo que el agente no debe explicar ni enseñar gratis (frase que sigue a «NO das clases ni explicaciones:»). */
  no_teach: string;
  /** Casos en los que el agente puede reservar una videollamada. */
  call_cases: CallCase[];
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
  no_teach: 'no expliques la materia que enseñamos ni cómo se hace el trabajo que ofrecemos, no enseñes a usar herramientas',
  call_cases: [
    { key: 'formacion_empresa', label: 'Formación para el equipo de una empresa', when: 'una empresa que quiere formación para su equipo' },
    { key: 'proyecto', label: 'Consultoría o proyecto a medida', when: 'una empresa o profesional que quiere consultoría o un proyecto a medida' },
    { key: 'colaboracion', label: 'Colaboración con un centro u otra empresa', when: 'un centro de formación, academia o empresa que quiere que colaboremos con ellos' },
  ],
  phone_call: { enabled: true, topics: 'el precio, la forma de pago o las condiciones' },
  pipelines: [],
  default_pipeline: '',
};

const text = (v: any, max: number) => String(v ?? '').replace(/[`$\\]/g, '').trim().slice(0, max);
const slug = (v: any) => String(v ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

/** Limpia lo que llega de pantalla o de la base de datos y completa con los valores por defecto. */
export function normalizeBusiness(raw: any): BusinessProfile {
  const r = raw && typeof raw === 'object' ? raw : {};
  const cases: CallCase[] = (Array.isArray(r.call_cases) ? r.call_cases : [])
    .map((c: any) => ({ key: slug(c?.key || c?.label), label: text(c?.label, 80), when: text(c?.when || c?.label, 240) }))
    .filter((c: CallCase) => c.key && c.label).slice(0, 8);
  const pipelines: LeadPipeline[] = (Array.isArray(r.pipelines) ? r.pipelines : [])
    .map((p: any) => ({ key: slug(p?.key || p?.label), label: text(p?.label || p?.key, 60), tag: text(p?.tag, 60), when: text(p?.when, 240) }))
    .filter((p: LeadPipeline) => p.key).slice(0, 12);
  const def = slug(r.default_pipeline);
  return {
    signer_name: text(r.signer_name, 80),
    signer_role: text(r.signer_role, 160),
    show_photo: r.show_photo === undefined ? BUSINESS_DEFAULTS.show_photo : !!r.show_photo,
    no_teach: text(r.no_teach, 400) || BUSINESS_DEFAULTS.no_teach,
    call_cases: Array.isArray(r.call_cases) ? cases : BUSINESS_DEFAULTS.call_cases,
    phone_call: {
      enabled: r.phone_call?.enabled === undefined ? BUSINESS_DEFAULTS.phone_call.enabled : !!r.phone_call.enabled,
      topics: text(r.phone_call?.topics, 240) || BUSINESS_DEFAULTS.phone_call.topics,
    },
    pipelines,
    default_pipeline: pipelines.some(p => p.key === def) ? def : (pipelines[pipelines.length - 1]?.key ?? ''),
  };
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
