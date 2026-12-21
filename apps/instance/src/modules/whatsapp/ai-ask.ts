import { anthropicKey, askClaude, CLAUDE_MODEL, isClaudeModel } from './agent-claude';
import { askGoogle, googleAiKey } from './agent-google';
import { askOpenai } from './agent-openai.util';
import { agentModelParams, askAgentModels, isGoogleAgent, googleBackup, openaiKey, providerOf, type AiProvider } from './agent-model.util';
import { reportAiDown } from '../costs/track';

/**
 * Una sola puerta para preguntar a la IA desde cualquier parte del programa: con clave de Claude contesta Claude y
 * OpenAI queda de reserva; sin ella, todo sigue yendo a OpenAI como siempre. Si hay clave de Google, su IA entra la
 * última, cuando las demás no pueden. Nadie elige el modelo en pantalla.
 */
export const NO_AI_KEY = 'Falta la clave de la inteligencia artificial: pon la de Claude o la de OpenAI en Configuración → Integraciones.';
/** ¿Hay alguna IA con la que escribir (Claude, OpenAI o la de apoyo de Google)? */
export function hasTextAi(): boolean { return !!(anthropicKey() || openaiKey() || googleAiKey()); }

/** Quita lo que solo entiende Claude antes de preguntar a otra IA. */
export function plainBody(body: any): any {
  const { cache_loop, ...rest } = body ?? {};
  return { ...rest, messages: (rest.messages ?? []).map((m: any) => { if (!m?.claude_content) return m; const { claude_content, ...clean } = m; return clean; }) };
}

/** Pregunta a un modelo concreto, sea de quien sea. `build` monta la consulta en formato chat para ese modelo. */
export function askModel(model: string, build: (model: string) => any, timeout = 30000): Promise<any> {
  if (isGoogleAgent(model)) return askGoogle(m => plainBody(build(m)), googleAiKey(), timeout);
  if (isClaudeModel(model)) return askClaude(build(model), anthropicKey(), timeout);
  return askOpenai(plainBody(build(model)), openaiKey(), timeout);
}

type Down = { provider: AiProvider; why: 'credit' | 'key'; reason: string };
const NAMES: Record<AiProvider, string> = { claude: 'Claude', openai: 'OpenAI', google: 'la IA de apoyo de Google' };

/** Pregunta por orden a los modelos y, si el proveedor principal está sin crédito o con la clave mal, avisa al negocio. */
export async function askInOrder(build: (model: string) => any, o: { models: string[]; timeout?: number; warn?: (t: string) => void }) {
  const down: Down[] = [];
  const out = await askAgentModels((m: string) => askModel(m, build, o.timeout), { models: o.models, warn: o.warn, down: (why, reason, provider) => { down.push({ why, reason, provider }); } });
  for (const d of down) reportAiDown({ ...d, backup: !!out.res, by: out.model ? NAMES[providerOf(out.model)] : undefined });
  return out;
}

export interface TextAsk {
  messages: any[]; response_format?: any;
  /** Tope de la respuesta y cuánto puede pensar Claude. */
  max: number; effort?: 'low' | 'medium';
  /** Los modelos de OpenAI que hacían esto (con sus parámetros), por orden. */
  openai: { model: string; params?: Record<string, unknown> }[];
  timeout?: number; warn?: (t: string) => void;
}

/** Consulta suelta (ficha, informes, borradores…). Devuelve la respuesta en forma de chat o lanza con el motivo. */
export async function askText(o: TextAsk): Promise<any> {
  const models = [...(anthropicKey() ? [CLAUDE_MODEL] : []), ...(openaiKey() || !(anthropicKey() || googleAiKey()) ? o.openai.map(x => x.model) : []), ...googleBackup()];
  const out = await askInOrder(model => ({
    model, messages: o.messages, ...(o.response_format ? { response_format: o.response_format } : {}),
    // Al de Google siempre se le dice el tope (`max`): sin él la respuesta saldría cortada.
    ...(isClaudeModel(model) || /^gemini-/.test(model) ? agentModelParams(model, o.max, o.effort) : o.openai.find(x => x.model === model)?.params ?? {}),
  }), { models, timeout: o.timeout, warn: o.warn });
  if (!out.res) throw new Error(out.reason);
  return { ...out.res.data, model: out.res.data?.model ?? out.model };
}
