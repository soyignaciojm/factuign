import { anthropicKey, CLAUDE_MODEL, isClaudeModel } from './agent-claude';
import { forgetGoogleFailures } from './agent-google';

/**
 * Modelo de OpenAI con el que contesta el agente de WhatsApp y del chat de la web.
 * Con clave de Claude guardada contesta antes Claude (`CLAUDE_MODEL`) y estos quedan de reserva.
 * Va fijo en el programa: quien usa la aplicación no tiene que elegir nada.
 * WHATSAPP_AGENT_MODEL (variable del servidor) solo existe para hacer pruebas.
 */
export const AGENT_MODEL = 'gpt-5.5';
/** Si el modelo principal no responde, se prueba con estos, en orden. */
export const AGENT_FALLBACKS = ['gpt-5.4', 'gpt-4.1', 'gpt-4o-mini'];

export function agentModels(): string[] {
  // En una instalación en marcha el modelo es siempre el fijo: la variable solo cuenta en pruebas.
  const test = process.env.NODE_ENV === 'production' ? '' : (process.env.WHATSAPP_AGENT_MODEL || '').trim();
  const claude = anthropicKey() ? [CLAUDE_MODEL] : [];
  // Con clave de Google guardada, su modelo queda el último: contesta cuando los demás no pueden.
  const google = googleBackup();
  // Sin clave de OpenAI sus modelos no pintan nada si hay otra IA que conteste.
  const openai = openaiKey() || !(claude.length || google.length) ? [AGENT_MODEL, ...AGENT_FALLBACKS] : [];
  return [...new Set([...(test ? [test] : []), ...claude, ...openai, ...google])];
}

/** La IA de apoyo de Google, si hay clave guardada: cubre las respuestas del agente y cualquier otro texto. */
export function googleBackup(): string[] { return (process.env.GOOGLE_AI_API_KEY || '').trim() ? [GOOGLE_AGENT] : []; }

export function openaiKey(): string { return (process.env.OPENAI_API_KEY || '').trim(); }

export type AiProvider = 'claude' | 'openai' | 'google';
export function providerOf(model: string): AiProvider { return isGoogleAgent(model) ? 'google' : isClaudeModel(model) ? 'claude' : 'openai'; }
/** Quién contesta en primer lugar con las claves que hay guardadas. */
export function mainProvider(): 'claude' | 'openai' { return anthropicKey() ? 'claude' : 'openai'; }

/** Nombre interno de la IA de apoyo de Google (el modelo real lo elige `agent-google.ts`). */
export const GOOGLE_AGENT = 'google:apoyo';
export function isGoogleAgent(model: string): boolean { return model.startsWith('google:'); }

/** La cuenta se ha quedado sin crédito (o tiene el pago parado): no sirve probar otro modelo del mismo proveedor. */
export function noCredit(err: any): boolean {
  const e = err?.response?.data?.error;
  return /insufficient_quota|credit_balance_exhausted|billing_not_active|billing_hard_limit_reached|account_deactivated/.test(`${e?.code ?? ''} ${e?.type ?? ''}`);
}
/** Por qué no puede contestar un proveedor entero: sin crédito o con la clave mal. */
export function providerDown(err: any): 'credit' | 'key' | '' {
  return noCredit(err) ? 'credit' : Number(err?.response?.status) === 401 ? 'key' : '';
}

/** Tiempo que se deja de lado un modelo que acaba de fallar, para no hacer esperar a cada cliente por él. */
export const MODEL_REST_MS = 10 * 60_000;
const resting = new Map<string, number>();
/** Olvida los descansos: al cambiar una clave (y en las pruebas) se vuelve a probar desde el primero. */
export function forgetModelFailures() { resting.clear(); forgetGoogleFailures(); }

/** Una respuesta sirve si trae texto o una función que ejecutar. */
export function usableAnswer(res: any): boolean {
  const m = res?.data?.choices?.[0]?.message;
  return !!m && (!!String(m.content ?? '').trim() || (Array.isArray(m.tool_calls) && m.tool_calls.length > 0));
}

/** Fallos pasajeros (saturación, caída momentánea): merece la pena repetir con el mismo modelo. */
export function passingFailure(err: any): boolean {
  const st = Number(err?.response?.status);
  return st === 408 || st === 409 || st === 429 || st >= 500;
}

/**
 * Pide la respuesta al modelo fijo y, si no la da, a los de reserva, para que el cliente nunca se quede sin contestar.
 * - Un fallo pasajero se repite una vez con el mismo modelo.
 * - Una respuesta vacía cuenta como fallo.
 * - El modelo que falla descansa unos minutos: los mensajes siguientes van directos al que funciona y, pasado ese
 *   tiempo, se vuelve a probar con el fijo.
 * Devuelve `null` si no ha contestado ninguno (quien llama decide qué decir al cliente).
 */
export async function askAgentModels<T = any>(
  ask: (model: string) => Promise<T>,
  o: { models?: string[]; now?: () => number; wait?: (ms: number) => Promise<void>; warn?: (text: string) => void; down?: (why: 'credit' | 'key', reason: string, provider: AiProvider) => void } = {},
): Promise<{ res: T; model: string; reason?: string } | { res: null; model: null; reason: string }> {
  const now = o.now ?? Date.now, wait = o.wait ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  const all = o.models ?? agentModels();
  // `@openai`, `@claude`: el proveedor entero está sin crédito o con la clave mal.
  const awake = all.filter(m => Math.max(resting.get(m) ?? 0, resting.get(`@${providerOf(m)}`) ?? 0) <= now());
  // Los que están descansando quedan como último recurso: mejor intentarlo que no contestar.
  const order = [...awake, ...all.filter(m => !awake.includes(m))];
  let reason = 'sin respuesta';
  const down = new Set<AiProvider>();
  for (const model of order) {
    const provider = providerOf(model);
    // Sin crédito o con la clave mal, los demás modelos del mismo proveedor fallarían igual: se pasa al siguiente proveedor.
    if (down.has(provider)) { resting.set(model, now() + MODEL_REST_MS); continue; }
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await ask(model);
        if (usableAnswer(res)) { resting.delete(model); resting.delete(`@${provider}`); return { res, model }; }
        reason = 'respuesta vacía';
        break;
      } catch (err: any) {
        reason = String(err?.response?.data?.error?.message ?? err?.response?.status ?? err?.code ?? err?.message ?? 'error').replace(/sk-[\w*-]+/g, 'sk-…').slice(0, 200);
        const why = provider === 'google' ? '' : providerDown(err);
        if (why) { down.add(provider); resting.set(`@${provider}`, now() + MODEL_REST_MS); o.down?.(why, reason, provider); break; }
        if (attempt === 0 && passingFailure(err)) { await wait(1200); continue; }
        break;
      }
    }
    resting.set(model, now() + MODEL_REST_MS);
    o.warn?.(`El modelo ${model} no ha respondido (${reason}): se prueba con el siguiente.`);
  }
  return { res: null, model: null, reason };
}

/**
 * Parámetros de la llamada según la familia del modelo. Los gpt-5 no admiten `max_tokens` ni `temperature`
 * y hay que decirles cuánto «pensar» antes de contestar (`reasoning_effort`); lo que piensan cuenta dentro
 * del tope de respuesta, por eso se les deja más margen.
 */
export function agentModelParams(model: string, maxTokens: number, effort: 'low' | 'medium' = 'low'): Record<string, unknown> {
  // Claude siempre piensa antes de contestar, y eso cuenta dentro del tope: sin margen la respuesta llegaría cortada.
  if (isClaudeModel(model)) return { max_completion_tokens: maxTokens + (effort === 'low' ? 3000 : 8000), reasoning_effort: effort };
  // gpt-5 y posteriores (gpt-5.6-terra, gpt-6.2-sol…): mismos parámetros.
  if (!/^(gpt-[5-9]|o\d)/.test(model)) return { max_tokens: maxTokens, temperature: 0.7 };
  const think = (process.env.WHATSAPP_AGENT_EFFORT || '').trim() || (/^gpt-5(-|$)/.test(model) ? 'minimal' : /^gpt-[6-9]/.test(model) ? 'low' : 'none'); // los gpt-6 no admiten «none»: lo mínimo es «low»
  const thinks = think !== 'none' && think !== 'minimal';
  return { max_completion_tokens: thinks ? maxTokens + 1500 : maxTokens, reasoning_effort: think };
}
