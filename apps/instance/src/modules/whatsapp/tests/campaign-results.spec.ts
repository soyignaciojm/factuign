import { CampaignsService } from '../campaigns.service';
import { MIN_PEOPLE_FOR_ANALYSIS, analysisInput, computeResults, costOf, parseAmount, toAmount } from '../campaign-results';
import { fakeSupabase } from './fake-supabase';

/** Lo que recibiría OpenAI: el cliente se sustituye entero, no se llama a ningún servicio. */
const create = jest.fn();

const T = 'empresa-1';
const KEY = 'a'.repeat(36);
const STEPS = [
  { id: 's1', when: { mode: 'delay', minutes: 0 }, text: 'Hola {{nombre}}, aquí tienes la guía: https://ejemplo.com/guia', media_type: '', media_url: '', buttons: ['Me interesa'], tpl: { name: 'wayp_c1_s1', hash: 'h', status: 'APPROVED' } },
  { id: 's2', when: { mode: 'delay', minutes: 1440 }, text: 'Hola {{nombre}}, mañana cerramos la matrícula.', media_type: '', media_url: '', buttons: [], tpl: { name: 'wayp_c1_s2', hash: 'h', status: 'APPROVED' } },
];
const campaign = (over: Record<string, unknown> = {}) => ({
  id: 'c1', tenant_id: T, name: 'Matrícula de enero', status: 'active', hook_key: KEY, entry: { webhook: true }, steps: JSON.parse(JSON.stringify(STEPS)), tags: {}, stop_on_reply: false, agent_replies: true,
  goal: { type: 'purchase', label: 'Matrícula', value: null }, currency: 'EUR', cost_per_message: 0.05, budget_limit: null, paused_reason: null, analysis: null, analysis_at: null, ...over,
});
const person = (n: number, over: Record<string, unknown> = {}) => ({
  id: `p${n}`, tenant_id: T, campaign_id: 'c1', conversation_id: `conv${n}`, phone: `+3460011${String(n).padStart(4, '0')}`, name: `Persona Número${n}`, email: `persona${n}@ejemplo.com`,
  source: 'webhook', fields: {}, step: 0, status: 'active', next_at: '2026-12-01T10:00:00Z', tries: 0, log: [], charges: [], paid_messages: 0, cost: 0,
  replied_at: null, clicked_at: null, converted_at: null, conversion_value: null, conversion_source: null, created_at: '2026-12-01T09:00:00Z', ...over,
});

/** Motor real de campañas con base de datos y WhatsApp simulados: nada sale de la máquina. */
function setup(opts: { camp?: Record<string, unknown>; people?: any[]; windowOpen?: boolean } = {}) {
  const sb = fakeSupabase({ wa_campaigns: [campaign(opts.camp)], wa_campaign_contacts: opts.people ?? [person(1)], whatsapp_messages: [], whatsapp_conversations: [] });
  let n = 0;
  const inbox: any = {
    inboundHooks: [], statusHooks: [], bookingHooks: [],
    ycloud: { createTemplate: jest.fn(async () => ({})), deleteTemplate: jest.fn(async () => ({})) },
    windowOpen: jest.fn(async () => !!opts.windowOpen),
    sendText: jest.fn(async () => ({ ok: true, ycloud_id: `libre-${++n}` })),
    sendMedia: jest.fn(async () => ({ ok: true, ycloud_id: `libre-${++n}` })),
    sendTemplateFull: jest.fn(async (_t: string, conversationId: string) => {
      const id = `wamid-${++n}`;
      sb.db.whatsapp_messages.push({ id: `m${n}`, conversation_id: conversationId, ycloud_message_id: id, direction: 'outbound' });
      return { ok: true, ycloud_id: id };
    }),
  };
  const svc = new CampaignsService(sb, inbox, { configured: false } as any);
  svc.onModuleInit();
  (svc as any).complete = create;
  const row = (id = 'p1') => sb.db.wa_campaign_contacts.find((r: any) => r.id === id);
  const camp = () => sb.db.wa_campaigns[0];
  /** Ejecuta el envío que le toca a una persona, como haría el motor. */
  const step = (id = 'p1') => (svc as any).step({ ...row(id), campaign: { ...camp() } });
  return { sb, svc, inbox, row, camp, step };
}

/** Base de datos de antes de la migración 035: pedir las columnas nuevas da error. */
function withoutMigration(sb: any) {
  const from = sb.from;
  const failing: any = new Proxy({}, { get: (_t, k) => k === 'then' ? (res: any) => res({ data: null, error: { message: 'column wa_campaign_contacts.converted_at does not exist' } }) : () => failing });
  sb.from = (table: string) => {
    const q = from(table); const select = q.select;
    q.select = (cols = '*') => /converted_at|charges|analysis|goal/.test(cols) ? failing : select(cols);
    return q;
  };
}

describe('Campañas: conversión', () => {
  it('aviso de conversión: marca, guarda el importe, saca de la secuencia y no cuenta dos veces', async () => {
    const { svc, row } = setup();
    const r = await svc.convertByHook(KEY, { contact: { phone: '600110001' }, amount: '490,00 €' });
    expect(r).toMatchObject({ ok: true, converted: true });
    expect(row()).toMatchObject({ conversion_value: 490, conversion_source: 'systeme', status: 'stopped', next_at: null });
    const first = row().converted_at;
    expect(first).toBeTruthy();

    const again = await svc.convertByHook(KEY, { contact: { phone: '600110001' }, amount: 990 });
    expect(again).toMatchObject({ ok: true, converted: false, reason: 'already_converted' });
    expect(row()).toMatchObject({ converted_at: first, conversion_value: 490 });
    expect((await svc.list(T)).campaigns[0].results).toMatchObject({ converted: 1, revenue: 490 });
  });

  it('aviso de conversión de alguien que no está en la campaña: motivo claro y no se crea nada', async () => {
    const { svc, sb } = setup();
    const r = await svc.convertByHook(KEY, { contact: { phone: '+34699999999', email: 'otra@ejemplo.com' }, total: 100 });
    expect(r).toMatchObject({ ok: false, reason: 'not_in_campaign' });
    expect(r.message).toContain('no está en esta campaña');
    expect(sb.db.wa_campaign_contacts).toHaveLength(1);
    expect(sb.db.wa_campaign_contacts[0].converted_at).toBeNull();
  });

  it('aviso de salida con objetivo «compra»: saca y cuenta la venta; el importe solo si viene', async () => {
    const { svc, row } = setup({ people: [person(1), person(2)] });
    await svc.stopByHook(KEY, { contact: { phone: '600110001' } });
    await svc.stopByHook(KEY, { contact: { phone: '600110002' }, importe: 250 });
    expect(row('p1')).toMatchObject({ status: 'stopped', conversion_source: 'systeme', conversion_value: null });
    expect(row('p1').converted_at).toBeTruthy();
    expect(row('p2')).toMatchObject({ status: 'stopped', conversion_value: 250 });
  });

  it('aviso de salida con otro objetivo: saca a la persona pero no la cuenta', async () => {
    const { svc, row } = setup({ camp: { goal: { type: 'manual' } } });
    await svc.stopByHook(KEY, { contact: { phone: '600110001' } });
    expect(row()).toMatchObject({ status: 'stopped', converted_at: null });
  });

  it('objetivo «que conteste»: al contestar queda convertida (y un botón de campaña no cuenta)', async () => {
    const { svc, sb, inbox, row } = setup({ camp: { goal: { type: 'reply' } } });
    sb.db.wa_campaign_contacts[0].campaign = sb.db.wa_campaigns[0];
    const event = { tenantId: T, conv: { id: 'conv1', phone: '+34600110001', contact_data: {} }, isNewConv: false };
    await inbox.inboundHooks[0]({ ...event, text: 'Me interesa', payload: 'camp:p1:0' });
    expect(row().converted_at).toBeNull();
    await inbox.inboundHooks[0]({ ...event, text: 'Sí, cuéntame más' });
    expect(row()).toMatchObject({ conversion_source: 'reply', status: 'active' });
    expect(row().replied_at).toBeTruthy();
    const first = row().converted_at;
    await inbox.inboundHooks[0]({ ...event, text: 'Otra cosa' });
    expect(row().converted_at).toBe(first);
    expect(svc).toBeDefined();
  });

  it('objetivo «reserva»: al confirmar la cita queda convertida; con otro objetivo, no', async () => {
    const a = setup({ camp: { goal: { type: 'booking', value: 60 } } });
    await a.inbox.bookingHooks[0]({ tenantId: T, conversationId: 'conv1' });
    expect(a.row()).toMatchObject({ conversion_source: 'agenda', conversion_value: 60, status: 'stopped' });
    await a.inbox.bookingHooks[0]({ tenantId: T, conversationId: 'conv1' });
    expect(a.sb.db.wa_campaign_contacts.filter((r: any) => r.converted_at)).toHaveLength(1);

    const b = setup();
    await b.inbox.bookingHooks[0]({ tenantId: T, conversationId: 'conv1' });
    expect(b.row().converted_at).toBeNull();
  });

  it('a mano: marcar con importe, repetir sin duplicar, desmarcar y «Ha cerrado» desde el chat', async () => {
    const { svc, row } = setup();
    expect(await svc.pendingForConversation(T, 'conv1')).toEqual([{ contact_id: 'p1', campaign_id: 'c1', campaign_name: 'Matrícula de enero', goal_label: 'Matrícula', default_value: null, currency: 'EUR' }]);
    expect(await svc.setConverted(T, 'p1', true, '1.250,50')).toMatchObject({ converted: true, already: false });
    expect(row()).toMatchObject({ conversion_value: 1250.5, conversion_source: 'manual' });
    expect(await svc.setConverted(T, 'p1', true, 10)).toMatchObject({ already: true });
    expect(row().conversion_value).toBe(1250.5);
    expect(await svc.pendingForConversation(T, 'conv1')).toEqual([]);
    await expect(svc.closeFromConversation(T, 'conv1')).rejects.toThrow('no está en ninguna campaña pendiente');

    await svc.setConverted(T, 'p1', false);
    expect(row()).toMatchObject({ converted_at: null, conversion_value: null, conversion_source: null });
    await svc.closeFromConversation(T, 'conv1', undefined, 300);
    expect(row()).toMatchObject({ conversion_value: 300, conversion_source: 'manual' });
    await expect(svc.setConverted(T, 'p1', true, 'gratis')).rejects.toThrow('importe');
    await expect(svc.setConverted('otra-empresa', 'p1', true)).rejects.toThrow('ya no está');
  });
});

describe('Campañas: coste', () => {
  it('dentro de las 24 h se envía el contenido libre y no cuesta nada', async () => {
    const { svc, inbox, row, step } = setup({ windowOpen: true });
    await step();
    expect(inbox.sendText).toHaveBeenCalledTimes(1);
    expect(inbox.sendTemplateFull).not.toHaveBeenCalled();
    expect(row()).toMatchObject({ step: 1, paid_messages: 0, charges: [] });
    expect((await svc.list(T)).campaigns[0].results).toMatchObject({ paid_messages: 0, cost: 0, cost_basis: 'none', cost_estimated: false });
  });

  it('fuera de las 24 h la plantilla es de pago: primero coste estimado, y real cuando YCloud lo confirma', async () => {
    const { svc, inbox, row, step } = setup();
    await step();
    expect(row()).toMatchObject({ step: 1, paid_messages: 1, cost: 0.05, cost_estimated: true });
    expect(row().charges).toEqual([expect.objectContaining({ id: 'wamid-1', step: 1 })]);
    let r = (await svc.list(T)).campaigns[0].results;
    expect(r).toMatchObject({ paid_messages: 1, cost: 0.05, cost_currency: 'EUR', cost_estimated: true, cost_basis: 'estimated', cost_per_lead: 0.05 });

    // «sent» trae un precio que YCloud documenta como estimado: no se toma por real.
    await inbox.statusHooks[0]({ id: 'wamid-1', status: 'sent', totalPrice: 0.09, currency: 'EUR' });
    expect(row().cost_estimated).toBe(true);
    await inbox.statusHooks[0]({ id: 'wamid-1', status: 'delivered', totalPrice: 0.0615, currency: 'EUR', pricingModel: 'PMP', pricingType: 'regular', pricingCategory: 'marketing' });
    expect(row()).toMatchObject({ paid_messages: 1, cost: 0.0615, cost_estimated: false });
    expect(row().charges[0]).toMatchObject({ real: 0.0615, cur: 'EUR', type: 'regular', cat: 'marketing' });
    r = (await svc.list(T)).campaigns[0].results;
    expect(r).toMatchObject({ cost: 0.0615, cost_estimated: false, cost_basis: 'real' });

    // Un mensaje de otra conversación o desconocido no toca nada.
    await inbox.statusHooks[0]({ id: 'wamid-desconocido', status: 'delivered', totalPrice: 9, currency: 'EUR' });
    expect(row().cost).toBe(0.0615);
  });

  it('un mensaje fallido no se cobra y deja de contar como de pago', async () => {
    const { inbox, row, step } = setup();
    await step();
    await inbox.statusHooks[0]({ id: 'wamid-1', status: 'failed', totalPrice: 0, currency: 'EUR' });
    expect(row()).toMatchObject({ paid_messages: 0, cost: 0 });
  });

  it('parte real y parte estimada; sin precio por mensaje y sin coste real, el coste queda sin datos', () => {
    const rows = [{ charges: [{ id: 'a', step: 1, at: '', real: 0.06, cur: 'EUR' }, { id: 'b', step: 2, at: '' }] }];
    expect(costOf(rows, { cost_per_message: 0.05, currency: 'EUR' })).toMatchObject({ cost: 0.11, basis: 'mixed', estimated: true, paid_messages: 2 });
    expect(costOf([{ charges: [{ id: 'b', step: 1, at: '' }] }], { cost_per_message: null })).toMatchObject({ cost: null, basis: 'unknown' });
    // YCloud cobra en otra moneda: el coste se da en esa moneda y la rentabilidad no se calcula mezclando monedas.
    const usd = [{ created_at: '2026-12-01T09:00:00Z', converted_at: '2026-12-01T12:00:00Z', conversion_value: 100, charges: [{ id: 'a', step: 1, at: '', real: 0.07, cur: 'USD' }] }];
    expect(computeResults(campaign(), usd)).toMatchObject({ cost: 0.07, cost_currency: 'USD', currency: 'EUR', revenue: 100, profit: null, roi: null, currency_mismatch: true });
  });

  it('tope de gasto: al alcanzarlo la campaña se pausa sola, anota el motivo y no envía más plantillas', async () => {
    const { svc, inbox, row, camp, step } = setup({ camp: { budget_limit: 0.1 }, people: [person(1), person(2), person(3)] });
    await step('p1');
    expect(camp().status).toBe('active');
    await step('p2');
    expect(camp()).toMatchObject({ status: 'paused' });
    expect(camp().paused_reason).toContain('Tope de gasto alcanzado: 0.1 EUR de 0.1 EUR');
    expect(inbox.sendTemplateFull).toHaveBeenCalledTimes(2);

    // Aunque el motor todavía la tuviera por activa (lote ya cargado), antes de un envío de pago vuelve a mirar el tope.
    camp().status = 'active';
    await step('p3');
    expect(inbox.sendTemplateFull).toHaveBeenCalledTimes(2);
    expect(row('p3')).toMatchObject({ step: 0, paid_messages: 0 });
    expect(camp().status).toBe('paused');

    const r = (await svc.list(T)).campaigns[0].results;
    expect(r).toMatchObject({ budget_limit: 0.1, budget_spent: 0.1 });
    expect(r.paused_reason).toContain('Tope de gasto');
    // No se puede volver a poner en marcha sin subir el tope; al subirlo, el motivo desaparece.
    await expect(svc.update(T, 'c1', { status: 'active' })).rejects.toThrow('tope de gasto');
    await svc.update(T, 'c1', { status: 'active', budget_limit: 5 });
    expect(camp()).toMatchObject({ status: 'active', paused_reason: null, budget_limit: 5 });
  });

  it('el coste real también puede hacer saltar el tope', async () => {
    const { inbox, camp, step } = setup({ camp: { budget_limit: 0.08 } });
    await step();
    expect(camp().status).toBe('active');
    await inbox.statusHooks[0]({ id: 'wamid-1', status: 'read', totalPrice: 0.09, currency: 'EUR' });
    expect(camp().status).toBe('paused');
  });
});

describe('Campañas: resultados', () => {
  it('con cero personas no hay divisiones por cero ni cifras imposibles', async () => {
    const { svc } = setup({ people: [] });
    const c = (await svc.list(T)).campaigns[0];
    expect(c.results).toMatchObject({ ready: true, people: 0, converted: 0, rate: null, revenue: 0, cost: 0, cost_per_lead: null, cost_per_conversion: null, profit: null, roi: null, avg_hours_to_convert: null });
    expect(JSON.stringify(c.results)).not.toMatch(/NaN|Infinity/);
    for (const v of Object.values(c.results)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
    // Lo que ya devolvía sigue ahí.
    expect(c).toMatchObject({ funnel: [0, 0], counts: { total: 0 }, problems: [], replied: 0, clicked: 0 });
    expect(c.conversion_url).toBe(`/webhooks/campaign/${KEY}/conversion`);
  });

  it('conversión, ingresos, coste por persona y por venta, rentabilidad y tiempo medio', () => {
    const rows = [
      person(1, { converted_at: '2026-12-01T13:00:00Z', conversion_value: 490, conversion_source: 'systeme', charges: [{ id: 'a', step: 1, at: '', real: 0.06, cur: 'EUR' }] }),
      person(2, { converted_at: '2026-12-02T09:00:00Z', conversion_value: null, conversion_source: 'manual', charges: [{ id: 'b', step: 1, at: '', real: 0.06, cur: 'EUR' }] }),
      person(3, { charges: [{ id: 'c', step: 1, at: '', real: 0.06, cur: 'EUR' }, { id: 'd', step: 2, at: '', real: 0.06, cur: 'EUR' }] }),
      person(4),
    ];
    expect(computeResults(campaign(), rows)).toMatchObject({
      people: 4, converted: 2, rate: 0.5, revenue: 490, paid_messages: 4, cost: 0.24, cost_estimated: false, cost_basis: 'real',
      cost_per_lead: 0.06, cost_per_conversion: 0.12, profit: 489.76, roi: 2041.67, avg_hours_to_convert: 14, by_source: { systeme: 1, manual: 1 },
    });
  });

  it('importes escritos de varias maneras', () => {
    expect([toAmount('490'), toAmount('1.234,50 €'), toAmount('1,234.50'), toAmount(49.9), toAmount('gratis'), toAmount('-5'), toAmount(NaN)]).toEqual([490, 1234.5, 1234.5, 49.9, null, null, null]);
    expect(parseAmount({ data: { contact: { phone: '600' }, price: '97,00' } })).toBe(97);
    expect(parseAmount({ contact: { email: 'a@b.es' } })).toBeNull();
  });

  it('sin la migración 035 las campañas se listan como antes, con los resultados vacíos y sin errores', async () => {
    const { svc, sb, row, step, inbox } = setup();
    withoutMigration(sb);
    const out = await svc.list(T);
    expect(out).toMatchObject({ ready: true, results_ready: false });
    expect(out.campaigns[0]).toMatchObject({ name: 'Matrícula de enero', funnel: [0, 0], counts: { total: 1, active: 1 } });
    expect(out.campaigns[0].results).toMatchObject({ ready: false, people: 1, converted: 0, rate: null, cost: null });
    expect(await svc.contacts(T, 'c1')).toHaveLength(1);
    // El motor sigue enviando, sin apuntar costes; los avisos antiguos siguen funcionando.
    await step();
    expect(inbox.sendTemplateFull).toHaveBeenCalledTimes(1);
    expect(row()).toMatchObject({ step: 1, charges: [] });
    await svc.update(T, 'c1', { name: 'Otro nombre', goal: { type: 'reply' }, budget_limit: 3 });
    expect(sb.db.wa_campaigns[0]).toMatchObject({ name: 'Otro nombre', budget_limit: null });
    expect(await svc.stopByHook(KEY, { contact: { phone: '600110001' } })).toEqual({ ok: true });
    expect(row()).toMatchObject({ status: 'stopped', converted_at: null });
    expect(await svc.convertByHook(KEY, { contact: { phone: '600110001' } })).toMatchObject({ ok: false, reason: 'not_ready' });
    expect(await svc.pendingForConversation(T, 'conv1')).toEqual([]);
    await expect(svc.analyze(T, 'c1')).rejects.toThrow('035');
  });
});

describe('Campañas: recomendaciones', () => {
  const savedKey = process.env.OPENAI_API_KEY;
  beforeEach(() => { create.mockReset(); process.env.OPENAI_API_KEY = 'clave-de-prueba'; });
  afterAll(() => { if (savedKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = savedKey; });

  const crowd = (n: number) => Array.from({ length: n }, (_x, i) => person(i + 1, {
    step: i % 3 === 0 ? 1 : 2, status: i % 3 === 0 ? 'active' : 'done', fields: { ciudad: 'Zaragoza', apellido: 'Garcés' },
    log: [{ step: 1, what: 'plantilla wayp_c1_s1', at: '2026-12-01T09:01:00Z' }, ...(i % 3 === 0 ? [] : [{ step: 2, what: 'plantilla wayp_c1_s2', at: '2026-12-02T09:01:00Z' }])],
    clicked_at: i % 4 === 0 ? '2026-12-01T09:30:00Z' : null, replied_at: i % 5 === 0 ? '2026-12-02T10:00:00Z' : null,
    converted_at: i % 10 === 0 ? '2026-12-02T12:00:00Z' : null, conversion_value: i % 10 === 0 ? 490 : null, conversion_source: i % 10 === 0 ? 'systeme' : null,
    charges: [{ id: `w${i}`, step: 1, at: '2026-12-01T09:01:00Z' }],
  }));

  it('por debajo del mínimo se rechaza diciendo cuántas personas faltan, sin llamar al modelo', async () => {
    const { svc } = setup({ people: crowd(MIN_PEOPLE_FOR_ANALYSIS - 8) });
    await expect(svc.analyze(T, 'c1')).rejects.toThrow(`hacen falta al menos ${MIN_PEOPLE_FOR_ANALYSIS} personas: ahora hay ${MIN_PEOPLE_FOR_ANALYSIS - 8}, faltan 8`);
    expect(create).not.toHaveBeenCalled();
  });

  it('sin clave de ninguna IA se rechaza con un mensaje claro', async () => {
    delete process.env.OPENAI_API_KEY; delete process.env.ANTHROPIC_API_KEY;
    const { svc } = setup({ people: crowd(MIN_PEOPLE_FOR_ANALYSIS) });
    await expect(svc.analyze(T, 'c1')).rejects.toThrow('clave de la inteligencia artificial');
    expect(create).not.toHaveBeenCalled();
  });

  it('al modelo solo van cifras agregadas: ni teléfonos, ni nombres, ni correos, ni campos de las personas', async () => {
    const people = crowd(60);
    const { svc, camp } = setup({ people });
    create.mockResolvedValueOnce({ choices: [{ message: { content: JSON.stringify({ summary: 'Se pierde gente entre el primer y el segundo mensaje.', recommendations: [
      { message: 2, problem: 'El segundo mensaje no da motivo para actuar', evidence: 'Llegó a 40 de 60 y solo convirtieron 6', change: 'Añadir la fecha límite y el enlace', alt_text: 'Hola {{nombre}}, mañana a las 20:00 cerramos la matrícula: https://ejemplo.com/guia' },
      { message: 0, problem: 'Pocas respuestas', evidence: 'Contestaron 12 de 60', change: 'Terminar con una pregunta', alt_text: 'no debería guardarse' },
      { message: 9, problem: '', evidence: '', change: '', alt_text: '' },
    ] }) } }] });

    const out = await svc.analyze(T, 'c1');

    const sent = JSON.stringify(create.mock.calls[0][0]);
    for (const p of people) { expect(sent).not.toContain(p.phone); expect(sent).not.toContain(p.phone.slice(3)); expect(sent).not.toContain(p.name); expect(sent).not.toContain(p.email); }
    for (const word of ['Persona', '@ejemplo.com', 'Zaragoza', 'Garcés', '+34', 'conv1', 'Matrícula de enero']) expect(sent).not.toContain(word);
    // Sí van los textos de los mensajes y las cifras.
    const input = JSON.parse(create.mock.calls[0][0].messages[1].content);
    expect(input.totals).toMatchObject({ people: 60, converted: 6, conversion_pct: 10, clicked: 15, replied: 12, revenue: 2940, paid_messages: 60, cost: 3, cost_is_estimated: true });
    expect(input.messages).toHaveLength(2);
    expect(input.messages[0]).toMatchObject({ n: 1, text: STEPS[0].text, reached: 60, reached_pct: 100, clicked_after: 15, paid_sends: 60 });
    expect(input.messages[1]).toMatchObject({ n: 2, reached: 40, wait: '1 día(s) después del anterior' });
    expect(input.messages[0].replied_after + input.messages[1].replied_after).toBe(12);
    expect(create.mock.calls[0][0]).toMatchObject({ openai: [{ model: 'gpt-4o-mini' }], response_format: { type: 'json_schema' } });
    expect(input).toEqual(JSON.parse(JSON.stringify(analysisInput(campaign(), people))));

    // Se guarda en la campaña, limpio, y no cambia ningún mensaje.
    expect(out.recommendations).toEqual([
      { step: 2, step_id: 's2', problem: 'El segundo mensaje no da motivo para actuar', evidence: 'Llegó a 40 de 60 y solo convirtieron 6', change: 'Añadir la fecha límite y el enlace', alt_text: 'Hola {{nombre}}, mañana a las 20:00 cerramos la matrícula: https://ejemplo.com/guia' },
      { step: null, step_id: '', problem: 'Pocas respuestas', evidence: 'Contestaron 12 de 60', change: 'Terminar con una pregunta', alt_text: '' },
    ]);
    expect(camp().analysis).toMatchObject({ summary: 'Se pierde gente entre el primer y el segundo mensaje.', people: 60, model: 'gpt-4o-mini' });
    expect(camp().analysis_at).toBe(out.at);
    expect(camp().steps).toEqual(STEPS);
    expect(camp().status).toBe('active');
  });

  it('si el modelo falla, error claro y no se guarda nada', async () => {
    const { svc, camp } = setup({ people: crowd(MIN_PEOPLE_FOR_ANALYSIS) });
    create.mockRejectedValueOnce(new Error('429'));
    await expect(svc.analyze(T, 'c1')).rejects.toThrow('No se ha podido obtener el análisis');
    expect(camp().analysis).toBeNull();
  });
});
