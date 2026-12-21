import { agentModels, askAgentModels, forgetModelFailures, usableAnswer, noCredit, AGENT_MODEL, AGENT_FALLBACKS, GOOGLE_AGENT, MODEL_REST_MS } from '../agent-model.util';
import { googleBody, pickGoogleModel, rankGoogleModels } from '../agent-google';
import { creditBalance, openaiSpent } from '../../costs/costs.util';

const ok = (text = 'Hola') => ({ data: { choices: [{ message: { content: text } }] } });
const fail = (status?: number) => Object.assign(new Error('fallo'), status ? { response: { status } } : { code: 'ECONNABORTED' });
const M = ['a', 'b', 'c'];
const wait = async () => undefined;

describe('modelo del agente: fijo y con reserva', () => {
  beforeEach(() => forgetModelFailures());

  it('en una instalación en marcha el modelo es el fijo aunque haya variable de pruebas', () => {
    const env = { ...process.env };
    process.env.NODE_ENV = 'production'; process.env.WHATSAPP_AGENT_MODEL = 'otro';
    expect(agentModels()).toEqual([AGENT_MODEL, ...AGENT_FALLBACKS]);
    process.env.NODE_ENV = 'test';
    expect(agentModels()[0]).toBe('otro');
    process.env = env;
  });

  it('si el fijo responde no se toca ningún otro', async () => {
    const ask = jest.fn().mockResolvedValue(ok());
    expect((await askAgentModels(ask, { models: M, wait })).model).toBe('a');
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('un fallo pasajero se repite con el mismo modelo', async () => {
    const ask = jest.fn().mockRejectedValueOnce(fail(429)).mockResolvedValue(ok());
    expect((await askAgentModels(ask, { models: M, wait })).model).toBe('a');
    expect(ask.mock.calls.map(c => c[0])).toEqual(['a', 'a']);
  });

  it('si el fijo no responde contesta el de reserva, y los mensajes siguientes van directos a él', async () => {
    let t = 1000;
    const ask = jest.fn(async (m: string) => { if (m === 'a') throw fail(404); return ok(); });
    expect((await askAgentModels(ask, { models: M, wait, now: () => t })).model).toBe('b');
    ask.mockClear();
    expect((await askAgentModels(ask, { models: M, wait, now: () => t })).model).toBe('b');
    expect(ask.mock.calls.map(c => c[0])).toEqual(['b']);
    // Pasado el descanso se vuelve a probar con el fijo.
    t += MODEL_REST_MS + 1; ask.mockClear();
    await askAgentModels(ask, { models: M, wait, now: () => t });
    expect(ask.mock.calls[0][0]).toBe('a');
  });

  it('una respuesta vacía o un corte de conexión cuentan como fallo', async () => {
    const ask = jest.fn().mockResolvedValueOnce(ok('  ')).mockRejectedValueOnce(fail()).mockResolvedValue(ok());
    expect((await askAgentModels(ask, { models: M, wait })).model).toBe('c');
    expect(usableAnswer({ data: { choices: [{ message: { content: null, tool_calls: [{}] } }] } })).toBe(true);
  });

  it('si no responde ninguno lo dice, y la vez siguiente lo vuelve a intentar con todos', async () => {
    const ask = jest.fn().mockRejectedValue(fail(401));
    const r = await askAgentModels(ask, { models: M, wait });
    expect(r.res).toBeNull();
    ask.mockReset(); ask.mockResolvedValue(ok());
    expect((await askAgentModels(ask, { models: M, wait })).model).toBe('a');
  });

  it('sin crédito en OpenAI no prueba sus otros modelos: contesta el apoyo de Google y avisa', async () => {
    const broke = Object.assign(new Error('429'), { response: { status: 429, data: { error: { code: 'insufficient_quota', message: 'You exceeded your current quota' } } } });
    expect(noCredit(broke)).toBe(true);
    expect(noCredit(fail(429))).toBe(false);
    const ask = jest.fn(async (m: string) => { if (m !== GOOGLE_AGENT) throw broke; return ok(); });
    const down = jest.fn();
    const r = await askAgentModels(ask, { models: ['a', 'b', GOOGLE_AGENT], wait, down });
    expect(r.model).toBe(GOOGLE_AGENT);
    expect(ask.mock.calls.map(c => c[0])).toEqual(['a', GOOGLE_AGENT]);
    expect(down).toHaveBeenCalledWith('credit', expect.stringContaining('quota'), 'openai');
    // El mensaje siguiente va directo al apoyo, sin hacer esperar al cliente.
    ask.mockClear();
    await askAgentModels(ask, { models: ['a', 'b', GOOGLE_AGENT], wait, down });
    expect(ask.mock.calls.map(c => c[0])).toEqual([GOOGLE_AGENT]);
  });

  it('sin crédito y sin apoyo: no contesta nadie y se avisa', async () => {
    const broke = Object.assign(new Error('429'), { response: { status: 429, data: { error: { type: 'insufficient_quota' } } } });
    const down = jest.fn();
    const r = await askAgentModels(jest.fn().mockRejectedValue(broke), { models: M, wait, down });
    expect(r.res).toBeNull();
    expect(down).toHaveBeenCalledTimes(1);
  });

  it('el apoyo de Google solo entra en la lista si hay clave guardada', () => {
    const before = process.env.GOOGLE_AI_API_KEY, openai = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = 'o';
    delete process.env.GOOGLE_AI_API_KEY;
    expect(agentModels()).not.toContain(GOOGLE_AGENT);
    process.env.GOOGLE_AI_API_KEY = 'clave';
    expect(agentModels().slice(-1)).toEqual([GOOGLE_AGENT]);
    expect(agentModels()[0]).toBe(AGENT_MODEL);
    if (before === undefined) delete process.env.GOOGLE_AI_API_KEY; else process.env.GOOGLE_AI_API_KEY = before;
    if (openai === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = openai;
  });

  it('elige el modelo flash estable más reciente de Google y adapta la consulta', () => {
    expect(pickGoogleModel(['models/gemini-2.5-pro', 'models/gemini-2.5-flash', 'models/gemini-2.5-flash-lite', 'models/gemini-3-flash-preview', 'models/gemini-2.0-flash'])).toBe('gemini-2.5-flash');
    expect(pickGoogleModel(['models/gemini-3-flash', 'models/gemini-2.5-flash'])).toBe('gemini-3-flash');
    expect(pickGoogleModel(['models/gemini-3-flash-preview', 'models/text-embedding-004'])).toBe('gemini-3-flash-preview');
    expect(pickGoogleModel([])).toBe('gemini-2.5-flash');
    // Detrás del mejor quedan los siguientes, por si el más nuevo está saturado.
    expect(rankGoogleModels(['models/gemini-3.8-flash', 'models/gemini-flash-latest', 'models/gemini-omni-1.2-flash', 'models/gemini-3.7-flash', 'models/gemini-2.5-flash', 'models/gemini-3.5-flash-lite', 'models/gemini-3-flash-preview'])).toEqual(['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash-lite']);
    const b = googleBody({ model: 'x', messages: [{ role: 'system', content: 'A' }, { role: 'system', content: 'B' }, { role: 'user', content: 'Hola' }], max_completion_tokens: 200, tools: [1] }, 'gemini-3-flash');
    expect(b.messages).toEqual([{ role: 'system', content: 'A\n\nB' }, { role: 'user', content: 'Hola' }]);
    expect(b.max_tokens).toBe(3200);
    expect(b.max_completion_tokens).toBeUndefined();
    expect(b.model).toBe('gemini-3-flash');
    expect(b.tools).toEqual([1]);
  });

  it('el saldo estimado resta solo lo gastado en OpenAI', () => {
    const rows: any[] = [
      { source: 'ai', model: 'gpt-5.4', amount: 1.25, currency: 'USD' }, { source: 'ai', model: 'gemini-2.5-flash', amount: 3, currency: 'USD' },
      { source: 'whatsapp', model: null, amount: 2, currency: 'USD' }, { source: 'ai', model: 'whisper-1', amount: '0.5', currency: 'USD' },
    ];
    expect(openaiSpent(rows)).toBe(1.75);
    expect(creditBalance(20, 1.75)).toBe(18.25);
  });
});
