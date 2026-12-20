import { aiCost, audioCost, byChannel, localDay, summarize, whatsappCharge, type CostRow } from '../costs.util';
import { setCostSink, trackAi } from '../track';

describe('coste de una consulta a la IA', () => {
  it('cobra aparte la entrada nueva, la repetida y la salida', () => {
    // gpt-5.4: 2,5 / 0,25 / 15 USD por millón
    const c = aiCost('gpt-5.4-2026-03-05', { prompt_tokens: 8000, completion_tokens: 60, prompt_tokens_details: { cached_tokens: 6784 } });
    expect(c).toMatchObject({ tokens_in: 8000, tokens_cached: 6784, tokens_out: 60, estimated: false });
    expect(c.amount).toBeCloseTo((1216 * 2.5 + 6784 * 0.25 + 60 * 15) / 1e6, 6);
  });
  it('no confunde el modelo pequeño con el grande', () => {
    const u = { prompt_tokens: 1_000_000 };
    expect(aiCost('gpt-5.4-mini', u).amount).toBe(0.75);
    expect(aiCost('gpt-5.4', u).amount).toBe(2.5);
    expect(aiCost('gpt-4o-mini-2024-07-18', u).amount).toBe(0.15);
    expect(aiCost('gpt-4o-2024-08-06', u).amount).toBe(2.5);
  });
  it('un modelo desconocido o sin datos de uso queda como estimado', () => {
    expect(aiCost('modelo-nuevo', { prompt_tokens: 1000 }).estimated).toBe(true);
    expect(aiCost('gpt-5.4', null)).toMatchObject({ amount: 0, estimated: true });
  });
  it('nunca da un importe negativo ni cuenta más repetido que entrada', () => {
    const c = aiCost('gpt-5.4', { prompt_tokens: 100, completion_tokens: -5, prompt_tokens_details: { cached_tokens: 900 } });
    expect(c.tokens_cached).toBe(100);
    expect(c.amount).toBeGreaterThanOrEqual(0);
  });
  it('los audios se cobran por minuto', () => {
    expect(audioCost(90)).toBeCloseTo(0.009, 6);
    expect(audioCost(NaN)).toBe(0);
  });
});

describe('resumen de costes', () => {
  const row = (o: Partial<CostRow>): CostRow => ({ created_at: '2026-12-09T10:00:00Z', source: 'ai', kind: 'agente', model: 'gpt-5.4', conversation_id: 'c1', client_id: null, tokens_in: 100, tokens_cached: 0, tokens_out: 10, amount: 0.01, currency: 'USD', estimated: false, ...o });
  it('separa IA y plantillas, por persona y por moneda', () => {
    const s = summarize([
      row({}), row({ amount: 0.02 }), row({ kind: 'ficha', model: 'gpt-4o-mini', amount: 0.001 }),
      row({ source: 'whatsapp', kind: 'marketing', model: 'promo', amount: 0.05 }),
      row({ source: 'whatsapp', kind: 'utility', model: 'aviso', amount: 0.03, currency: 'EUR', conversation_id: 'c2' }),
      row({ kind: 'correo', conversation_id: null, client_id: 'k1', amount: 0.04 }),
    ]);
    const usd = s.totals.find(t => t.currency === 'USD');
    expect(usd).toMatchObject({ ai_calls: 4, templates: 1 });
    expect(usd.ai).toBeCloseTo(0.071, 6);
    expect(usd.whatsapp).toBeCloseTo(0.05, 6);
    expect(s.totals.find(t => t.currency === 'EUR').whatsapp).toBeCloseTo(0.03, 6);
    const c1 = s.people.find(p => p.conversation_id === 'c1');
    expect(c1.ai).toBeCloseTo(0.031, 6);
    expect(c1.total).toBeCloseTo(0.081, 6);
    expect(s.people.find(p => p.client_id === 'k1' && !p.conversation_id).ai).toBeCloseTo(0.04, 6);
    expect(s.conversations_with_ai).toBe(1);
    expect(s.ai_per_conversation).toBeCloseTo(0.031, 6);
    expect(s.by_kind[0]).toMatchObject({ source: 'whatsapp', kind: 'marketing' });
  });
  it('el día es el de Madrid, no el de Londres', () => {
    expect(localDay('2026-12-09T23:30:00Z')).toBe('2026-12-10');
    expect(summarize([row({ created_at: '2026-12-09T23:30:00Z' })]).by_day[0].day).toBe('2026-12-10');
  });
});

describe('apuntar un coste', () => {
  it('no hace nada si el control de costes no está en marcha y nunca rompe a quien llama', () => {
    setCostSink(null);
    expect(() => trackAi({ kind: 'agente', model: 'gpt-5.4' })).not.toThrow();
    setCostSink(() => { throw new Error('caído'); });
    expect(() => trackAi({ kind: 'agente', model: 'gpt-5.4' })).not.toThrow();
    const seen: any[] = [];
    setCostSink(e => seen.push(e));
    trackAi({ kind: 'ficha', model: 'gpt-4o-mini', conversationId: 'x' });
    expect(seen).toHaveLength(1);
    setCostSink(null);
  });
});

describe('precio de un mensaje de WhatsApp', () => {
  it('no apunta el precio provisional de un mensaje solo «enviado»', () => {
    expect(whatsappCharge({ status: 'sent', totalPrice: 0.02, currency: 'USD' })).toEqual({ action: 'skip' });
    expect(whatsappCharge({ status: 'delivered' })).toEqual({ action: 'skip' });
  });
  it('un mensaje gratuito o fallido borra lo apuntado', () => {
    expect(whatsappCharge({ status: 'read', totalPrice: 0, pricingType: 'free_customer_service' })).toEqual({ action: 'delete' });
    expect(whatsappCharge({ status: 'delivered', totalPrice: 0.02, pricingType: 'free_customer_service' })).toEqual({ action: 'delete' });
    expect(whatsappCharge({ status: 'failed', totalPrice: 0.05 })).toEqual({ action: 'delete' });
  });
  it('una plantilla entregada se apunta con su precio y categoría', () => {
    expect(whatsappCharge({ status: 'delivered', totalPrice: 0.0432, currency: 'usd', pricingType: 'regular', pricingCategory: 'MARKETING' }))
      .toEqual({ action: 'save', amount: 0.0432, currency: 'USD', kind: 'marketing' });
  });
});

describe('gasto por canal', () => {
  const row = (o: Partial<CostRow>): CostRow => ({ created_at: '2026-12-09T10:00:00Z', source: 'ai', kind: 'agente', model: 'gpt-5.4', conversation_id: 'wa1', client_id: null, tokens_in: 0, tokens_cached: 0, tokens_out: 0, amount: 0.01, currency: 'USD', estimated: false, ...o });
  it('separa WhatsApp, chat de la web, correos, informes, campañas y plantillas', () => {
    const r = byChannel([
      row({}), row({ kind: 'ficha' }), row({ kind: 'audio' }),
      row({ conversation_id: 'web1' }),
      row({ kind: 'correo', conversation_id: null, amount: 0.04 }),
      row({ kind: 'informe', conversation_id: null, amount: 0.1 }),
      row({ kind: 'campana', conversation_id: null }),
      row({ kind: 'conocimiento', conversation_id: null, amount: 0 }),
      row({ source: 'whatsapp', kind: 'marketing', amount: 0.05 }),
    ], new Set(['web1']));
    expect(r.map(x => x.channel)).toEqual(['whatsapp', 'web', 'correos', 'informes', 'campanas', 'conocimiento', 'plantillas']);
    expect(r[0]).toMatchObject({ amount: 0.03, count: 3 });
    expect(r[6]).toMatchObject({ amount: 0.05, count: 1 });
  });
});

describe('Prospección desglosada', () => {
  const { prospectingBreakdown, searchRows, channelOf, openaiSpent } = require('../costs.util');
  const ai = (kind: string, amount: number): CostRow => ({ created_at: '2026-12-19T10:00:00Z', source: 'ai', kind, model: 'gpt-5.5', conversation_id: null, client_id: null, tokens_in: 0, tokens_cached: 0, tokens_out: 0, amount, currency: 'USD', estimated: false });
  const searches = searchRows([
    { cost_usd: 0.9287, finished_at: '2026-12-17T11:00:00Z', created_at: '2026-12-17T10:50:00Z' },
    { cost_usd: '0.8087', finished_at: null, created_at: '2026-12-19T20:00:00Z' },
    { cost_usd: 0, finished_at: '2026-12-19T20:00:00Z' }, { cost_usd: null, created_at: '2026-12-19T20:00:00Z' },
  ]);
  const rows = [...searches, ai('prospeccion', 0.4), ai('prospeccion_correos', 0.25), ai('agente', 3)];

  it('una búsqueda sin coste no cuenta y la fecha es la de cuando terminó', () => {
    expect(searches).toHaveLength(2);
    expect(searches[0]).toMatchObject({ source: 'apify', kind: 'prospeccion_busqueda', amount: 0.9287, created_at: '2026-12-17T11:00:00Z' });
    expect(searches[1].created_at).toBe('2026-12-19T20:00:00Z');
  });
  it('separa buscar, puntuar y crear correos, y da el total', () => {
    expect(prospectingBreakdown(rows)).toMatchObject({ search: 1.7374, searches: 2, scoring: 0.4, scoring_calls: 1, emails: 0.25, emails_calls: 1, total: 2.3874 });
  });
  it('los tres van al canal de Prospección', () => {
    for (const r of rows.slice(0, 4)) expect(channelOf(r, new Set())).toBe('prospeccion');
    expect(byChannel(rows, new Set()).find(c => c.channel === 'prospeccion')).toMatchObject({ amount: 2.3874, count: 4 });
  });
  it('las búsquedas suman al total, pero no como IA ni como WhatsApp, ni restan crédito de OpenAI', () => {
    const s = summarize(rows);
    expect(s.totals[0]).toMatchObject({ total: 5.3874, ai: 3.65, whatsapp: 0, search: 1.7374, searches: 2, ai_calls: 3, templates: 0 });
    expect(s.by_model.every(m => m.model === 'gpt-5.5')).toBe(true);
    expect(s.people).toHaveLength(0);
    expect(openaiSpent(rows)).toBe(3.65);
  });
});
