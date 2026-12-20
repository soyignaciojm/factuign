import Anthropic from '@anthropic-ai/sdk';
import { transformJSONSchema } from '@anthropic-ai/sdk/lib/transform-json-schema';

/**
 * IA de Claude (Anthropic). Con su clave guardada es la primera que contesta en todo lo que es texto; OpenAI y Google
 * quedan de reserva. El resto del programa habla el formato de chat de OpenAI: aquí la pregunta se traduce al ir y la
 * respuesta al volver, así que quien llama recibe siempre la misma forma (`choices[0].message`, `usage.prompt_tokens`…).
 * Claude no transcribe audios ni calcula los vectores de la base de conocimiento: eso sigue en OpenAI.
 */
export const CLAUDE_MODEL = 'claude-opus-5-5';
export function isClaudeModel(model: string): boolean { return model.startsWith('claude-'); }
/** «off» = se ha quitado la clave desde la pantalla para volver a OpenAI. */
export function anthropicKey(): string { const k = (process.env.ANTHROPIC_API_KEY || '').trim(); return k.startsWith('sk-ant-') ? k : ''; }

/** Si Claude declina una consulta por un falso positivo de sus filtros, la propia Anthropic la repite con otro modelo suyo. */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
/** A partir de este tope la respuesta se recibe por partes: una petición larga de una sola vez se corta por tiempo. */
const STREAM_FROM = 8000;

const parse = (v: unknown) => { try { const o = JSON.parse(String(v || '{}')); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };

/** Pregunta en formato chat → formato de Claude. */
export function toClaudeBody(body: any): any {
  const msgs = (body?.messages ?? []) as any[];
  const system: any[] = msgs.filter(m => m.role === 'system' && String(m.content ?? '').trim()).map(m => ({ type: 'text', text: String(m.content) }));
  // El primer bloque es el fijo: marcado así, al repetirse se cobra a una fracción del precio.
  if (system.length > 1) system[0].cache_control = { type: 'ephemeral' };

  const messages: { role: 'user' | 'assistant'; content: any[] }[] = [];
  const push = (role: 'user' | 'assistant', blocks: any[]) => {
    if (!blocks.length) return;
    const last = messages[messages.length - 1];
    if (last?.role === role) last.content.push(...blocks); else messages.push({ role, content: [...blocks] });
  };
  for (const m of msgs) {
    const text = String(m.content ?? '');
    const said = text.trim() ? [{ type: 'text', text }] : [];
    if (m.role === 'user') push('user', said);
    else if (m.role === 'tool') push('user', [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: text || '(vacío)' }]);
    // Lo que contestó Claude se le devuelve tal cual (incluido lo que pensó): así lo exige al seguir tras una función.
    else if (m.role === 'assistant') push('assistant', m.claude_content ?? [...said, ...(m.tool_calls ?? []).map((c: any) => ({ type: 'tool_use', id: c.id, name: c.function?.name, input: parse(c.function?.arguments) }))]);
  }
  // La conversación tiene que empezar y acabar en la otra persona.
  if (messages[0]?.role !== 'user') messages.unshift({ role: 'user', content: [{ type: 'text', text: '(La conversación ya está empezada.)' }] });
  if (messages[messages.length - 1].role !== 'user') messages.push({ role: 'user', content: [{ type: 'text', text: '(Sigue.)' }] });

  const out: any = {
    model: body.model, messages, max_tokens: Number(body.max_completion_tokens ?? body.max_tokens) || 4000,
    output_config: { effort: body.reasoning_effort ?? 'low' },
  };
  // Claude no admite obligar a usar una función: se le pide con palabras y `askClaude` comprueba que la ha usado.
  const forced = forcedTool(body);
  if (forced) system.push({ type: 'text', text: `AHORA: responde usando la función ${forced}. No contestes con texto.` });
  if (system.length) out.system = system;
  if (body.tools?.length) {
    out.tools = body.tools.map((t: any) => ({ name: t.function.name, description: t.function.description, input_schema: t.function.parameters ?? { type: 'object', properties: {} } }));
    out.tool_choice = { type: body.tool_choice === 'none' ? 'none' : 'auto' };
  }
  const schema = body.response_format?.type === 'json_schema' ? body.response_format.json_schema?.schema : null;
  if (schema) out.output_config.format = { type: 'json_schema', schema: transformJSONSchema(schema) };
  // Conversaciones de varias vueltas con funciones: cada vuelta repite todo lo anterior, y así se cobra con descuento.
  if (body.cache_loop) out.cache_control = { type: 'ephemeral' };
  return out;
}

export function forcedTool(body: any): string {
  return typeof body?.tool_choice === 'object' ? String(body.tool_choice?.function?.name ?? '') : '';
}

/** Deja solo el JSON de una respuesta que pueda venir con una frase alrededor o entre marcas de código. */
export function onlyJson(text: string): string {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  return a >= 0 && b > a ? text.slice(a, b + 1) : text;
}

/** Respuesta de Claude → forma de chat. Una negativa o un JSON a medias quedan como respuesta vacía: contesta el siguiente. */
export function fromClaudeMessage(msg: any, body: any = {}): any {
  const blocks: any[] = msg?.content ?? [];
  const wantsJson = !!body.response_format;
  const bad = msg?.stop_reason === 'refusal' || (msg?.stop_reason === 'max_tokens' && (wantsJson || blocks.some(b => b.type === 'tool_use')));
  const text = bad ? '' : blocks.filter(b => b.type === 'text').map(b => b.text).join('').trim();
  const tool_calls = bad ? [] : blocks.filter(b => b.type === 'tool_use').map(b => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }));
  const u = msg?.usage ?? {};
  const cached = Number(u.cache_read_input_tokens) || 0, written = Number(u.cache_creation_input_tokens) || 0;
  const input = (Number(u.input_tokens) || 0) + cached + written, output = Number(u.output_tokens) || 0;
  return {
    model: msg?.model,
    choices: [{ message: {
      role: 'assistant', content: (wantsJson ? onlyJson(text) : text) || null,
      ...(tool_calls.length ? { tool_calls, claude_content: blocks } : {}),
    } }],
    usage: { prompt_tokens: input, completion_tokens: output, total_tokens: input + output, prompt_tokens_details: { cached_tokens: cached, cache_write_tokens: written } },
  };
}

/** Error de la librería → la forma de error que entiende el resto del programa (`err.response.status`, `data.error`). */
export function claudeError(err: any): Error {
  const status = Number(err?.status) || 0;
  const e = err?.error?.error ?? err?.error ?? {};
  const message = String(e?.message ?? err?.message ?? 'error').slice(0, 300);
  const out: any = new Error(message);
  if (!status) { out.code = err?.name === 'APIConnectionTimeoutError' ? 'ECONNABORTED' : 'ECONNRESET'; return out; }
  const broke = status === 402 || e?.type === 'billing_error' || /credit balance is too low/i.test(message);
  out.response = { status, data: { error: { message, type: e?.type, ...(broke ? { code: 'insufficient_quota' } : {}) } } };
  return out;
}

/** Aparte para poder simularlo en las pruebas. */
export const claudeClient = { create: (key: string, timeout: number): Pick<Anthropic, 'beta'> => new Anthropic({ apiKey: key, timeout, maxRetries: 0 }) };

export async function askClaude(body: any, key: string, timeout = 30000): Promise<{ data: any }> {
  const params = { ...toClaudeBody(body), betas: [FALLBACK_BETA], fallbacks: 'default' as const };
  const client = claudeClient.create(key, timeout);
  const once = async () => fromClaudeMessage(params.max_tokens > STREAM_FROM
    ? await client.beta.messages.stream(params).finalMessage()
    : await client.beta.messages.create({ ...params, stream: false }), body);
  try {
    const first = await once();
    const forced = forcedTool(body);
    if (!forced || first.choices[0].message.tool_calls?.length) return { data: first };
    const second = await once();
    // La consulta de más también se paga: se suma para que Costes cuadre.
    for (const k of ['prompt_tokens', 'completion_tokens', 'total_tokens']) second.usage[k] += first.usage[k];
    for (const k of ['cached_tokens', 'cache_write_tokens']) second.usage.prompt_tokens_details[k] += first.usage.prompt_tokens_details[k];
    return { data: second };
  } catch (err: any) { throw claudeError(err); }
}
