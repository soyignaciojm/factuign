import axios from 'axios';

/**
 * IA de apoyo de Google (Gemini) para el agente: solo contesta cuando OpenAI no puede (sin crédito, clave mal,
 * caída). Se usa la puerta de Google compatible con el formato de OpenAI, así el agente envía lo mismo.
 * La clave se guarda en Configuración → Integraciones (`GOOGLE_AI_API_KEY`).
 */
export const GOOGLE_AI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
/** Si no se puede leer la lista de modelos de la cuenta, se prueba con este. */
export const GOOGLE_AI_DEFAULT = 'gemini-2.5-flash';

export function googleAiKey(): string { return (process.env.GOOGLE_AI_API_KEY || '').trim(); }

/**
 * Elige el modelo de la lista que da Google: el «flash» estable más reciente (rápido y barato, como pide un chat);
 * si no hay ninguno estable, el flash más reciente aunque sea de prueba. Nadie tiene que elegirlo a mano.
 */
export function pickGoogleModel(ids: string[]): string {
  const clean = ids.map(i => String(i ?? '').replace(/^models\//, '')).filter(i => /^gemini-/.test(i) && !/lite|image|tts|live|audio|embedding|vision|thinking|exp/.test(i));
  const version = (id: string) => Number(/^gemini-(\d+(?:\.\d+)?)-/.exec(id)?.[1] ?? 0);
  const best = (list: string[]) => list.sort((a, b) => version(b) - version(a) || a.length - b.length)[0];
  return best(clean.filter(i => /^gemini-\d+(\.\d+)?-flash$/.test(i))) ?? best(clean.filter(i => /-flash/.test(i))) ?? GOOGLE_AI_DEFAULT;
}

let cached: { key: string; model: string; at: number } | null = null;
/** Modelo de Google que se usa con esta clave (se mira la lista de la cuenta cada 6 horas). */
export async function googleModel(key: string): Promise<string> {
  if (cached && cached.key === key && Date.now() - cached.at < 6 * 3600_000) return cached.model;
  let model = GOOGLE_AI_DEFAULT;
  try {
    const res = await axios.get(`${GOOGLE_AI_URL}/models`, { headers: { Authorization: `Bearer ${key}` }, timeout: 8000 });
    model = pickGoogleModel(((res.data?.data ?? []) as any[]).map(m => m?.id));
  } catch { /* se sigue con el modelo por defecto: si la clave está mal, fallará la consulta y se sabrá ahí */ }
  cached = { key, model, at: Date.now() };
  return model;
}

/** Adapta la consulta del agente a Google: un solo bloque de sistema y margen para lo que el modelo «piensa». */
export function googleBody(body: any, model: string): any {
  const msgs = (body?.messages ?? []) as any[];
  const system = msgs.filter(m => m.role === 'system').map(m => String(m.content ?? '')).join('\n\n');
  const { max_completion_tokens, max_tokens, ...rest } = body ?? {};
  const cap = Number(max_tokens ?? max_completion_tokens ?? 200);
  return {
    ...rest, model,
    messages: [...(system ? [{ role: 'system', content: system }] : []), ...msgs.filter(m => m.role !== 'system')],
    // Estos modelos piensan antes de contestar y eso cuenta dentro del tope: sin margen, la respuesta llega cortada.
    max_tokens: cap + 1500, temperature: 0.7, reasoning_effort: 'low',
  };
}

/** Pide la respuesta a Google. `build` es la misma función que monta la consulta para OpenAI. */
export async function askGoogle(build: (model: string) => any, key: string, timeout = 30000) {
  const model = await googleModel(key);
  const body = googleBody(build(model), model);
  const post = (b: any) => axios.post(`${GOOGLE_AI_URL}/chat/completions`, b, { headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, timeout });
  try { return await post(body); }
  catch (err: any) {
    // Algún modelo no admite ese nivel de «pensar»: se repite sin indicarlo.
    if (Number(err?.response?.status) !== 400) throw err;
    const { reasoning_effort, ...plain } = body;
    return post(plain);
  }
}
