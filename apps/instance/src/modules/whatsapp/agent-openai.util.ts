import axios from 'axios';

/**
 * Llamada del agente a OpenAI. Los modelos que solo saben contestar «pensando» (gpt-6.2-sol, gpt-6.3-astra…) no
 * admiten funciones por la vía de siempre (/v1/chat/completions) y hay que hablarles por /v1/responses. Para que
 * el resto del agente no note la diferencia, la pregunta se traduce al ir y la respuesta al volver: quien llama
 * recibe siempre la misma forma (`choices[0].message`, `usage.prompt_tokens`…).
 */
const viaResponses = new Set<string>();

/** Pregunta en formato chat → formato de /v1/responses. */
export function toResponsesBody(body: any): Record<string, unknown> {
  const out: Record<string, unknown> = {
    model: body.model,
    store: false,
    input: (body.messages ?? []).map((m: any) => ({ role: m.role === 'system' ? 'developer' : m.role, content: m.content })),
  };
  if (body.tools?.length) {
    out.tools = body.tools.map((t: any) => ({ type: 'function', name: t.function.name, description: t.function.description, parameters: t.function.parameters }));
    const c = body.tool_choice;
    out.tool_choice = c && typeof c === 'object' ? { type: 'function', name: c.function?.name } : (c ?? 'auto');
  }
  const max = body.max_completion_tokens ?? body.max_tokens;
  if (max) out.max_output_tokens = max;
  if (body.reasoning_effort) out.reasoning = { effort: body.reasoning_effort };
  return out;
}

/** Respuesta de /v1/responses → forma de chat. */
export function fromResponsesData(data: any): any {
  const items: any[] = data?.output ?? [];
  const content = items.filter(i => i.type === 'message')
    .flatMap(i => (i.content ?? []).filter((c: any) => c.type === 'output_text').map((c: any) => c.text)).join('').trim();
  const tool_calls = items.filter(i => i.type === 'function_call')
    .map(i => ({ id: i.call_id ?? i.id, type: 'function', function: { name: i.name, arguments: i.arguments ?? '{}' } }));
  const u = data?.usage ?? {};
  return {
    model: data?.model,
    choices: [{ message: { role: 'assistant', content: content || null, ...(tool_calls.length ? { tool_calls } : {}) } }],
    usage: {
      prompt_tokens: u.input_tokens ?? 0,
      completion_tokens: u.output_tokens ?? 0,
      total_tokens: u.total_tokens ?? 0,
      prompt_tokens_details: { cached_tokens: u.input_tokens_details?.cached_tokens ?? 0 },
      completion_tokens_details: { reasoning_tokens: u.output_tokens_details?.reasoning_tokens ?? 0 },
    },
  };
}

/** ¿El error dice que este modelo hay que usarlo por /v1/responses? */
export function needsResponses(e: any): boolean {
  return /\/v1\/responses/.test(String(e?.response?.data?.error?.message ?? ''));
}

export async function askOpenai(body: any, key: string, timeout = 30000): Promise<{ data: any }> {
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const responses = async () => ({ data: fromResponsesData((await axios.post('https://api.openai.com/v1/responses', toResponsesBody(body), { headers, timeout })).data) });
  if (viaResponses.has(body.model)) return responses();
  try {
    return await axios.post('https://api.openai.com/v1/chat/completions', body, { headers, timeout });
  } catch (e) {
    if (!needsResponses(e)) throw e;
    viaResponses.add(body.model);
    return responses();
  }
}
