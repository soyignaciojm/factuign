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
}

let sink: ((e: AiCostEvent) => void) | null = null;
export function setCostSink(fn: ((e: AiCostEvent) => void) | null) { sink = fn; }
export function trackAi(e: AiCostEvent): void {
  try { sink?.(e); } catch { /* el control de costes nunca rompe una respuesta */ }
}

/** OpenAI no puede contestar por falta de crédito o por la clave: `backup` dice si ha contestado la IA de apoyo. */
export interface AiDownEvent { why: 'credit' | 'key'; reason: string; backup: boolean }
let downSink: ((e: AiDownEvent) => void) | null = null;
export function setAiDownSink(fn: ((e: AiDownEvent) => void) | null) { downSink = fn; }
export function reportAiDown(e: AiDownEvent): void {
  try { downSink?.(e); } catch { /* un aviso nunca rompe una respuesta */ }
}
