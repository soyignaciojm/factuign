/**
 * Pipelines comerciales a los que el agente de WhatsApp asigna cada contacto nuevo.
 * El servidor MCP de Systeme.io no expone los pipelines del CRM, así que la asignación
 * se hace con la ETIQUETA de cada uno (la regla «etiqueta añadida → …» vive en Systeme.io).
 * Para cambiar fechas, etiquetas o añadir un pipeline, editar solo esta lista.
 */
export interface LeadPipeline { key: string; label: string; tag: string; when: string; }

export const LEAD_PIPELINES: LeadPipeline[] = [
  { key: 'presencial1112', label: 'presencial1112', tag: 'PRESENCIAL112',
    when: 'Interesado en la formación GRATUITA del 1 de diciembre (sesión gratis presencial).' },
  { key: 'claude', label: 'claude', tag: 'CLAUPRESENCIAL',
    when: 'Interesado en la formación de Claude del 10 de diciembre (Claude para directivos, de pago).' },
  { key: 'consultoria', label: 'consultoria', tag: 'consultoria',
    when: 'Interesado en servicios: consultoría, automatización, agentes de IA, desarrollo a medida o cualquier otra cosa.' },
];

export const DEFAULT_PIPELINE = 'consultoria';

export function resolvePipeline(key?: string): LeadPipeline {
  return LEAD_PIPELINES.find(p => p.key === key) ?? LEAD_PIPELINES.find(p => p.key === DEFAULT_PIPELINE)!;
}
