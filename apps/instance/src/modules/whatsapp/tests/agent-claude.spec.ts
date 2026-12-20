import { askClaude, claudeClient, claudeError, CLAUDE_MODEL, fromClaudeMessage, onlyJson, toClaudeBody } from '../agent-claude';
import { agentModelParams, agentModels, forgetModelFailures, mainProvider, textModels, AGENT_MODEL, AGENT_FALLBACKS, GOOGLE_AGENT } from '../agent-model.util';
import * as openai from '../agent-openai.util';
import { askInOrder, askText, hasTextAi, plainBody } from '../ai-ask';
import { setAiDownSink } from '../../costs/track';
import { aiCost, openaiSpent, providerSpent } from '../../costs/costs.util';

const KEY = 'sk-ant-prueba';
const env = { ...process.env };
const say = (text: string, extra: any = {}) => ({ model: CLAUDE_MODEL, stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '', signature: 'f' }, { type: 'text', text }], usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 800, cache_creation_input_tokens: 50 }, ...extra });
const use = (name: string, input: any = {}) => say('', { stop_reason: 'tool_use', content: [{ type: 'thinking', thinking: '', signature: 'f' }, { type: 'tool_use', id: 't1', name, input }] });
const apiError = (status: number, type: string, message: string) => Object.assign(new Error(`${status} ${message}`), { status, error: { type: 'error', error: { type, message } } });
const TOOL = { type: 'function', function: { name: 'book_appointment', description: 'Reserva', parameters: { type: 'object', properties: { day: { type: 'string' } } } } };

function claude(...answers: any[]) {
  const create = jest.fn(), next = async (p: any) => { create(p); const a = answers.length > 1 ? answers.shift() : answers[0]; if (a instanceof Error) throw a; return a; };
  const stream = jest.fn((p: any) => ({ finalMessage: () => next(p) }));
  jest.spyOn(claudeClient, 'create').mockReturnValue({ beta: { messages: { create: next, stream } } } as any);
  return { create, stream };
}

beforeEach(() => {
  forgetModelFailures();
  process.env = { ...env, ANTHROPIC_API_KEY: KEY, OPENAI_API_KEY: 'sk-prueba' };
  delete process.env.GOOGLE_AI_API_KEY; delete process.env.WHATSAPP_AGENT_MODEL;
});
afterEach(() => { jest.restoreAllMocks(); setAiDownSink(null as any); process.env = env; });

describe('quién contesta primero', () => {
  it('con clave de Claude contesta Claude y OpenAI queda de reserva', () => {
    process.env.GOOGLE_AI_API_KEY = 'g';
    expect(agentModels()).toEqual([CLAUDE_MODEL, AGENT_MODEL, ...AGENT_FALLBACKS, GOOGLE_AGENT]);
    expect(textModels()).not.toContain(GOOGLE_AGENT);
    expect(mainProvider()).toBe('claude');
  });
  it('sin clave de OpenAI no se prueban sus modelos', () => {
    process.env.OPENAI_API_KEY = '';
    expect(agentModels()).toEqual([CLAUDE_MODEL]);
    expect(hasTextAi()).toBe(true);
  });
  it('sin clave de Claude, o quitada desde la pantalla, todo sigue como antes', () => {
    for (const k of ['', 'off']) { process.env.ANTHROPIC_API_KEY = k; expect(agentModels()).toEqual([AGENT_MODEL, ...AGENT_FALLBACKS]); expect(mainProvider()).toBe('openai'); }
  });
});

describe('traducción de la pregunta', () => {
  it('separa las instrucciones, marca el bloque fijo y no manda lo que Claude rechaza', () => {
    const b = toClaudeBody({ model: CLAUDE_MODEL, temperature: 0.7, tools: [TOOL], tool_choice: 'auto', ...agentModelParams(CLAUDE_MODEL, 500),
      messages: [{ role: 'system', content: 'Fijo' }, { role: 'system', content: 'Hoy es domingo' }, { role: 'user', content: 'Hola' }] });
    expect(b.system).toEqual([{ type: 'text', text: 'Fijo', cache_control: { type: 'ephemeral' } }, { type: 'text', text: 'Hoy es domingo' }]);
    expect(b.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'Hola' }] }]);
    expect(b.max_tokens).toBe(3500);
    expect(b.output_config).toEqual({ effort: 'low' });
    expect(b.tools[0]).toMatchObject({ name: 'book_appointment', input_schema: { type: 'object' } });
    for (const k of ['temperature', 'thinking', 'reasoning_effort', 'response_format']) expect(b).not.toHaveProperty(k);
  });
  it('la conversación empieza y acaba en la persona, y junta mensajes seguidos del mismo lado', () => {
    const b = toClaudeBody({ model: CLAUDE_MODEL, messages: [{ role: 'assistant', content: 'Hola' }, { role: 'user', content: 'a' }, { role: 'user', content: 'b' }, { role: 'assistant', content: 'c' }] });
    expect(b.messages.map((m: any) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user']);
    expect(b.messages[2].content).toHaveLength(2);
  });
  it('tras usar una función se le devuelve lo que pensó, sin tocar', () => {
    const msg = fromClaudeMessage(use('book_appointment', { day: 'lunes' })).choices[0].message;
    expect(JSON.parse(msg.tool_calls[0].function.arguments)).toEqual({ day: 'lunes' });
    const b = toClaudeBody({ model: CLAUDE_MODEL, messages: [{ role: 'user', content: 'x' }, msg, { role: 'tool', tool_call_id: 't1', content: 'hecho' }] });
    expect(b.messages[1].content[0]).toEqual({ type: 'thinking', thinking: '', signature: 'f' });
    expect(b.messages[2].content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 't1' });
  });
  it('a las demás IA no les llega nada de eso', () => {
    const msg = fromClaudeMessage(use('book_appointment')).choices[0].message;
    const b = plainBody({ model: 'gpt', cache_loop: true, messages: [msg] });
    expect(b).not.toHaveProperty('cache_loop'); expect(b.messages[0]).not.toHaveProperty('claude_content'); expect(b.messages[0].tool_calls).toHaveLength(1);
  });
  it('un formato de datos estricto se traduce al suyo', () => {
    const schema = { type: 'object', additionalProperties: false, required: ['a'], properties: { a: { type: ['string', 'null'] }, n: { type: 'integer', minimum: 1 } } };
    const b = toClaudeBody({ model: CLAUDE_MODEL, messages: [{ role: 'user', content: 'x' }], response_format: { type: 'json_schema', json_schema: { name: 's', strict: true, schema } } });
    expect(b.output_config.format.type).toBe('json_schema');
    expect(b.output_config.format.schema.properties.n).not.toHaveProperty('minimum');
  });
});

describe('respuesta', () => {
  it('una negativa o un dato a medias cuentan como respuesta vacía', () => {
    expect(fromClaudeMessage(say('Hola', { stop_reason: 'refusal' })).choices[0].message.content).toBeNull();
    expect(fromClaudeMessage(say('{"a":', { stop_reason: 'max_tokens' }), { response_format: { type: 'json_object' } }).choices[0].message.content).toBeNull();
    expect(fromClaudeMessage(say('Hola')).choices[0].message.content).toBe('Hola');
    expect(onlyJson('Aquí va:\n```json\n{"a":{"b":1}}\n```')).toBe('{"a":{"b":1}}');
  });
  it('si se le pide una función y contesta con texto, se repite una vez y se suma el gasto', async () => {
    const c = claude(say('Te la reservo'), use('book_appointment'));
    const r = await askClaude({ model: CLAUDE_MODEL, messages: [{ role: 'user', content: 'x' }], tools: [TOOL], tool_choice: { type: 'function', function: { name: 'book_appointment' } } }, KEY);
    expect(c.create).toHaveBeenCalledTimes(2);
    expect(c.create.mock.calls[0][0].tool_choice).toEqual({ type: 'auto' });
    expect(r.data.choices[0].message.tool_calls).toHaveLength(1);
    expect(r.data.usage.prompt_tokens).toBe(1900);
  });
  it('una respuesta larga se recibe por partes', async () => {
    const c = claude(say('Informe'));
    await askClaude({ model: CLAUDE_MODEL, messages: [{ role: 'user', content: 'x' }], max_completion_tokens: 16000 }, KEY);
    expect(c.stream).toHaveBeenCalledTimes(1);
  });
  it('coste: lo repetido con descuento, lo guardado con recargo', () => {
    const c = aiCost(CLAUDE_MODEL, fromClaudeMessage(say('Hola')).usage);
    expect(c.estimated).toBe(false);
    expect(c.amount).toBeCloseTo((100 * 4 + 50 * 5 + 800 * 0.2 + 20 * 20) / 1e6, 6);
  });
});

describe('sin crédito, clave mala y reservas', () => {
  const broke = apiError(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.');
  const body = (model: string) => ({ model, messages: [{ role: 'user', content: 'x' }] });

  it('reconoce la falta de crédito y los fallos de conexión', () => {
    expect((claudeError(broke) as any).response.data.error.code).toBe('insufficient_quota');
    expect((claudeError(apiError(402, 'billing_error', 'x')) as any).response.data.error.code).toBe('insufficient_quota');
    expect((claudeError(apiError(400, 'invalid_request_error', 'otro')) as any).response.data.error.code).toBeUndefined();
    expect((claudeError(new Error('red')) as any).code).toBe('ECONNRESET');
  });
  it('Claude sin crédito: contesta OpenAI y se avisa diciendo quién ha contestado', async () => {
    claude(broke); const sink = jest.fn(); setAiDownSink(sink);
    const gpt = jest.spyOn(openai, 'askOpenai').mockResolvedValue({ data: { choices: [{ message: { content: 'Hola' } }] } } as any);
    const r = await askInOrder(body, { models: textModels() });
    expect(r.model).toBe(AGENT_MODEL);
    expect(gpt).toHaveBeenCalledTimes(1);
    expect(sink).toHaveBeenCalledWith(expect.objectContaining({ provider: 'claude', why: 'credit', backup: true, by: 'OpenAI' }));
  });
  it('los dos sin crédito: se avisa de los dos y el error dice el motivo', async () => {
    claude(broke); const sink = jest.fn(); setAiDownSink(sink);
    jest.spyOn(openai, 'askOpenai').mockRejectedValue({ response: { status: 429, data: { error: { code: 'insufficient_quota', message: 'sin cuota' } } } });
    await expect(askText({ messages: [{ role: 'user', content: 'x' }], max: 100, openai: [{ model: 'gpt-4o' }, { model: 'gpt-4o-mini' }] })).rejects.toThrow('sin cuota');
    expect(sink.mock.calls.map(c => [c[0].provider, c[0].backup])).toEqual([['claude', false], ['openai', false]]);
  });
  it('una consulta suelta usa en OpenAI sus modelos y parámetros de siempre', async () => {
    process.env.ANTHROPIC_API_KEY = '';
    const gpt = jest.spyOn(openai, 'askOpenai').mockResolvedValue({ data: { choices: [{ message: { content: '{}' } }] } } as any);
    const r = await askText({ messages: [{ role: 'user', content: 'x' }], max: 100, openai: [{ model: 'gpt-4o', params: { temperature: 0 } }] });
    expect(gpt.mock.calls[0][0]).toMatchObject({ model: 'gpt-4o', temperature: 0 });
    expect(r.model).toBe('gpt-4o');
  });
  it('el gasto de cada cuenta va por separado', () => {
    const row = (model: string, amount: number) => ({ source: 'ai', model, amount, currency: 'USD' }) as any;
    const rows = [row(CLAUDE_MODEL, 1), row('gpt-5.5', 2), row('gemini-3.6-flash', 4)];
    expect(openaiSpent(rows)).toBe(2); expect(providerSpent(rows, 'claude')).toBe(1);
  });
});
