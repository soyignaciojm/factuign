import { agentModels, askAgentModels, forgetModelFailures, usableAnswer, AGENT_MODEL, AGENT_FALLBACKS, MODEL_REST_MS } from '../agent-model.util';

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
});
