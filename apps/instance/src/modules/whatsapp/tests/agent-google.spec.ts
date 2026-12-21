import axios from 'axios';
import { agentModels, forgetModelFailures, GOOGLE_AGENT } from '../agent-model.util';
import { askText, hasTextAi } from '../ai-ask';
import { awakeFirst, googleAudioMime, googleUsage, googleWait, transcribeGoogle } from '../agent-google';
import * as openai from '../agent-openai.util';
import { setAiDownSink } from '../../costs/track';

const env = process.env;
const busy = { response: { status: 503, data: [{ error: { message: 'high demand' } }] } };
const answer = (content: string, extra: any = {}) => ({ data: { model: 'g', choices: [{ message: { content }, finish_reason: 'stop', ...extra }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 40 } } });
let n = 0;
beforeEach(() => {
  // Una clave distinta en cada prueba: la lista de modelos se recuerda por clave.
  process.env = { ...env, OPENAI_API_KEY: 'o', GOOGLE_AI_API_KEY: `g${++n}`, ANTHROPIC_API_KEY: '' }; delete process.env.WHATSAPP_AGENT_MODEL;
  forgetModelFailures();
  jest.spyOn(axios, 'get').mockResolvedValue({ data: { data: ['gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-3.5-flash-lite'].map(id => ({ id: `models/${id}` })) } });
});
afterEach(() => { jest.restoreAllMocks(); setAiDownSink(null as any); process.env = env; });
const noCredit = () => jest.spyOn(openai, 'askOpenai').mockRejectedValue({ response: { status: 429, data: { error: { code: 'insufficient_quota', message: 'sin crédito' } } } });
const ask = (extra: any = {}) => askText({ messages: [{ role: 'user', content: 'x' }], max: 900, openai: [{ model: 'gpt-4o' }], ...extra });

describe('Gemini de apoyo en los textos', () => {
  it('sin crédito en OpenAI escribe Google, y el aviso lo dice', async () => {
    noCredit(); const sink = jest.fn(); setAiDownSink(sink);
    const post = jest.spyOn(axios, 'post').mockResolvedValue(answer('Hecho'));
    const r = await ask();
    expect(r.choices[0].message.content).toBe('Hecho');
    expect(r.usage.completion_tokens).toBe(30);
    expect((post.mock.calls[0][1] as any).max_tokens).toBe(3900);
    expect(sink).toHaveBeenCalledWith(expect.objectContaining({ provider: 'openai', why: 'credit', backup: true }));
  });
  it('mientras OpenAI contesta, Google no se toca', async () => {
    jest.spyOn(openai, 'askOpenai').mockResolvedValue(answer('De OpenAI') as any);
    const post = jest.spyOn(axios, 'post');
    expect((await ask()).choices[0].message.content).toBe('De OpenAI');
    expect(post).not.toHaveBeenCalled();
  });
  it('si el más nuevo está saturado pasa al siguiente, y la vez siguiente ya no espera por él', async () => {
    noCredit();
    const post = jest.spyOn(axios, 'post').mockImplementation(async (_u, b: any) => { if (b.model === 'gemini-3.8-flash') throw busy; return answer('ok'); });
    await ask(); await ask();
    expect(post.mock.calls.map(c => (c[1] as any).model)).toEqual(['gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-2.5-flash']);
    expect(awakeFirst(['gemini-3.8-flash', 'gemini-2.5-flash'])).toEqual(['gemini-2.5-flash', 'gemini-3.8-flash']);
  });
  it('una respuesta con formato cortada a medias no vale: prueba el siguiente', async () => {
    noCredit();
    jest.spyOn(axios, 'post').mockResolvedValueOnce(answer('{"a":', { finish_reason: 'length' })).mockResolvedValueOnce(answer('{"a":1}'));
    expect((await ask({ response_format: { type: 'json_object' } })).choices[0].message.content).toBe('{"a":1}');
  });
  it('con la clave de Google mal no insiste con los demás', async () => {
    noCredit();
    const post = jest.spyOn(axios, 'post').mockRejectedValue({ response: { status: 401, data: {} } });
    await expect(ask()).rejects.toThrow();
    expect(post).toHaveBeenCalledTimes(1);
  });
  it('con solo la clave de Google también se escribe, sin pasar por OpenAI', () => {
    process.env.OPENAI_API_KEY = '';
    expect(agentModels()).toEqual([GOOGLE_AGENT]);
    expect(hasTextAi()).toBe(true);
  });
  it('reparte la espera y cuenta lo que piensa', () => {
    expect([googleWait(30000, false), googleWait(30000, true), googleWait(180000, false)]).toEqual([10000, 30000, 60000]);
    expect(googleUsage({ prompt_tokens: 1, completion_tokens: 4, total_tokens: 5 }).completion_tokens).toBe(4);
  });
});

describe('notas de voz con Google', () => {
  const reply = (text: string) => ({ data: { candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 300, totalTokenCount: 340 } } });
  it('transcribe, empezando por el ligero, y devuelve lo gastado', async () => {
    const post = jest.spyOn(axios, 'post').mockResolvedValue(reply('Hola, soy Laura'));
    const r = await transcribeGoogle(Buffer.from('audio'), 'audio/ogg; codecs=opus', process.env.GOOGLE_AI_API_KEY!);
    expect(r).toEqual({ text: 'Hola, soy Laura', model: 'gemini-3.5-flash-lite', usage: { prompt_tokens: 300, completion_tokens: 40, total_tokens: 340 } });
    expect(String(post.mock.calls[0][0])).not.toContain(process.env.GOOGLE_AI_API_KEY);
  });
  it('si no habla nadie, vacío; y no admite audios enormes', async () => {
    jest.spyOn(axios, 'post').mockResolvedValue(reply('[nada]'));
    expect((await transcribeGoogle(Buffer.from('a'), '', 'k')).text).toBe('');
    await expect(transcribeGoogle(Buffer.alloc(15 * 1024 * 1024), '', 'k')).rejects.toThrow('demasiado largo');
    expect(googleAudioMime('audio/mpeg')).toBe('audio/mp3');
  });
});
