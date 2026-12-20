import type { AiUsage } from './costs.util';

/**
 * Apunta el coste de una consulta a la IA desde cualquier parte del programa, sin tener que inyectar nada:
 * `trackAi({ kind: 'agente', model, usage, conversationId })`. Nunca lanza ni frena a quien la llama; si el
 * control de costes no está en marcha (pruebas, simulador) no hace nada.
 */
export interface AiCostEvent {
  /** Para qué se usó: agente, ficha, resumen_cita, audio, conocimiento, correo, informe, campana. */
  kind: string;
  model: string;
  usage?: AiUsage | null;
  /** Audios: segundos transcritos. */
  seconds?: number;
  /** Cuando el proveedor no devuelve tokens: caracteres enviados, para estimarlos. */
  chars?: number;
  tenantId?: string | null;
  conversationId?: string | null;
  clientId?: string | null;
  /** Prospección: la búsqueda a la que pertenece el gasto. */
  searchId?: string | null;
}

let sink: ((e: AiCostEvent) => void) | null = null;
export function setCostSink(fn: ((e: AiCostEvent) => void) | null) { sink = fn; }
/** Conversación ficticia de «Probar al agente»: su gasto se apunta, pero sin conversación (no existe en la base de datos). */
export const SANDBOX_CONVERSATION = '00000000-0000-4000-8000-0000000000aa';
export function trackAi(e: AiCostEvent): void {
  if (e?.conversationId === SANDBOX_CONVERSATION) e = { ...e, conversationId: undefined };
  try { sink?.(e); } catch { /* el control de costes nunca rompe una respuesta */ }
}

/** Lo que ha cobrado Apify por una ejecución de una búsqueda de negocios. `runId` evita apuntarla dos veces. */
export interface SearchCostEvent { tenantId: string; searchId: string; runId: string; usd: number }
let searchSink: ((e: SearchCostEvent) => void) | null = null;
export function setSearchCostSink(fn: ((e: SearchCostEvent) => void) | null) { searchSink = fn; }
export function trackSearch(e: SearchCostEvent): void {
  try { if (e?.usd > 0 && e.runId) searchSink?.(e); } catch { /* el control de costes nunca rompe una búsqueda */ }
}

/** Claude u OpenAI no pueden contestar por falta de crédito o por la clave: `backup` dice si ha contestado otra IA y `by`, cuál. */
export interface AiDownEvent { why: 'credit' | 'key'; reason: string; backup: boolean; provider?: 'claude' | 'openai' | 'google'; by?: string }
let downSink: ((e: AiDownEvent) => void) | null = null;
export function setAiDownSink(fn: ((e: AiDownEvent) => void) | null) { downSink = fn; }
export function reportAiDown(e: AiDownEvent): void {
  try { downSink?.(e); } catch { /* un aviso nunca rompe una respuesta */ }
}
