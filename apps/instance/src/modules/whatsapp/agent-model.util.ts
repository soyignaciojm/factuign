/**
 * Modelo con el que contesta el agente de WhatsApp y del chat de la web.
 * Va fijo en el programa: quien usa la aplicación no tiene que elegir nada.
 * WHATSAPP_AGENT_MODEL (variable del servidor) solo existe para hacer pruebas.
 */
export const AGENT_MODEL = 'gpt-5.5';
/** Si el modelo principal no responde, se prueba con estos, en orden. */
export const AGENT_FALLBACKS = ['gpt-5.4', 'gpt-4.1', 'gpt-4o-mini'];

export function agentModels(): string[] {
  // En una instalación en marcha el modelo es siempre el fijo: la variable solo cuenta en pruebas.
  const test = process.env.NODE_ENV === 'production' ? '' : (process.env.WHATSAPP_AGENT_MODEL || '').trim();
  const first = test || AGENT_MODEL;
  // Con clave de Google guardada, su modelo queda el último: contesta cuando OpenAI no puede.
  const google = (process.env.GOOGLE_AI_API_KEY || '').trim() ? [GOOGLE_AGENT] : [];
  return [first, ...AGENT_FALLBACKS.filter(m => m !== first), ...google];
}

/** Nombre interno de la IA de apoyo de Google (el modelo real lo elige `agent-google.ts`). */
export const GOOGLE_AGENT = 'google:apoyo';
export function isGoogleAgent(model: string): boolean { return model.startsWith('google:'); }

/** La cuenta de OpenAI se ha quedado sin crédito (o tiene el pago parado): no sirve probar otro modelo suyo. */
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
/** Solo para pruebas. */
export function forgetModelFailures() { resting.clear(); }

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
  o: { models?: string[]; now?: () => number; wait?: (ms: number) => Promise<void>; warn?: (text: string) => void; down?: (why: 'credit' | 'key', reason: string) => void } = {},
): Promise<{ res: T; model: string } | { res: null; model: null; reason: string }> {
  const now = o.now ?? Date.now, wait = o.wait ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  const all = o.models ?? agentModels();
  const awake = all.filter(m => (resting.get(m) ?? 0) <= now());
  // Los que están descansando quedan como último recurso: mejor intentarlo que no contestar.
  const order = [...awake, ...all.filter(m => !awake.includes(m))];
  let reason = 'sin respuesta';
  let openaiDown = false;
  for (const model of order) {
    // Sin crédito o con la clave mal, los demás modelos de OpenAI fallarían igual: se pasa directamente al apoyo.
    if (openaiDown && !isGoogleAgent(model)) { resting.set(model, now() + MODEL_REST_MS); continue; }
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await ask(model);
        if (usableAnswer(res)) { resting.delete(model); return { res, model }; }
        reason = 'respuesta vacía';
        break;
      } catch (err: any) {
        reason = String(err?.response?.data?.error?.message ?? err?.response?.status ?? err?.code ?? err?.message ?? 'error').replace(/sk-[\w*-]+/g, 'sk-…').slice(0, 200);
        const why = isGoogleAgent(model) ? '' : providerDown(err);
        if (why) { openaiDown = true; o.down?.(why, reason); break; }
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
export function agentModelParams(model: string, maxTokens: number): Record<string, unknown> {
  // gpt-5 y posteriores (gpt-5.6-terra, gpt-6.2-sol…): mismos parámetros.
  if (!/^(gpt-[5-9]|o\d)/.test(model)) return { max_tokens: maxTokens, temperature: 0.7 };
  const effort = (process.env.WHATSAPP_AGENT_EFFORT || '').trim() || (/^gpt-5(-|$)/.test(model) ? 'minimal' : /^gpt-[6-9]/.test(model) ? 'low' : 'none'); // los gpt-6 no admiten «none»: lo mínimo es «low»
  const thinks = effort !== 'none' && effort !== 'minimal';
  return { max_completion_tokens: thinks ? maxTokens + 1500 : maxTokens, reasoning_effort: effort };
}
