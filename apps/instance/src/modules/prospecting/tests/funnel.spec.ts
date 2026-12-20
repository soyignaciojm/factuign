import { MIN_SAMPLE, campaignResult, clientKeys, clientMatch, compare, costPer, costsOf, funnelOf, isClient, rate, stepResults, type FunnelLead } from '../funnel.util';
import { checkReview } from '../assistant.util';
import { cleanLog, cleanSequence } from '../sequence.util';

const sent = (step_id: string) => ({ step_id, channel: 'email' as const, at: '2026-12-21T09:00:00Z', to: 'a@b.es' });
const lead = (o: Partial<FunnelLead> = {}): FunnelLead => ({ id: Math.random().toString(36).slice(2), stage: 'nuevo', emails: ['a@b.es'], ...o });
const many = (n: number, o: Partial<FunnelLead>) => Array.from({ length: n }, () => lead(o));

describe('embudo de una búsqueda', () => {
  it('cuenta cada paso una vez por negocio', () => {
    const f = funnelOf([
      lead({ emails: [] }),
      lead({ seq_id: 's1', seq: { enrolled_at: 'x', sent: [] } }),
      lead({ seq_id: 's1', seq: { sent: [sent('a'), sent('b')], clicked_at: 'x' } }),
      lead({ seq_id: 's1', seq: { sent: [sent('a')], replied_at: 'x' }, stage: 'cita' }),
      lead({ seq_id: 's1', seq: { sent: [sent('a')], stopped_reason: 'baja' }, stage: 'no_interesado' }),
      lead({ seq_id: 's1', seq: { sent: [sent('a')], replied_at: 'x' }, client: true }),
    ]);
    expect(f).toEqual({ businesses: 6, with_email: 5, in_campaign: 5, emailed: 4, emails_sent: 5, clicked: 1, replied: 2, unsubscribed: 1, not_interested: 1, appointments: 2, clients: 1, were_clients: 0 });
  });
  it('lo enviado en campañas anteriores también cuenta como contactado', () => {
    expect(funnelOf([lead({ seq_id: 's2', seq: { sent: [], past: [sent('z')] } })])).toMatchObject({ emailed: 1, emails_sent: 1 });
  });
  it('sin respuestas ni clientes no se inventa un coste por unidad', () => {
    const f = funnelOf(many(14, {}));
    expect(costsOf(f, { search: 0.93, ai: 0.07, total: 1 })).toEqual({ per_business: 0.0714, per_reply: null, per_appointment: null, per_client: null });
    expect(costPer(0, 5)).toBeNull();
    expect(rate(0, 0)).toBeNull();
    expect(rate(3, 40)).toBe(7.5);
  });
});

describe('comparar campañas', () => {
  const camp = (name: string, emailed: number, replied: number) => campaignResult(name, name, [...many(replied, { seq_id: name, seq: { sent: [sent('a')], replied_at: 'x' } }), ...many(emailed - replied, { seq_id: name, seq: { sent: [sent('a')] } })]);
  it('sin envíos no hay nada que comparar', () => {
    expect(compare([campaignResult('a', 'A', many(3, { seq_id: 'a', seq: { sent: [] } }))]).verdict).toBe('sin_envios');
  });
  it('con pocos negocios no declara ganadora aunque una vaya el triple de bien', () => {
    const r = compare([camp('A', 3, 2), camp('B', 5, 0)]);
    expect(r.verdict).toBe('pocos_datos');
    expect(r.best).toBeUndefined();
    expect(camp('A', 3, 2)).toMatchObject({ enough: false, missing: MIN_SAMPLE - 3, reply_rate: 66.7 });
  });
  it('una sola campaña con datos tampoco basta para comparar', () => {
    expect(compare([camp('A', 40, 8), camp('B', 4, 0)]).verdict).toBe('pocos_datos');
  });
  it('con datos suficientes y diferencia clara, hay ganadora; si se parecen, empate', () => {
    expect(compare([camp('A', 40, 8), camp('B', 40, 2)])).toMatchObject({ verdict: 'ganadora', best: 'A', worst: 'B' });
    expect(compare([camp('A', 40, 4), camp('B', 40, 3)]).verdict).toBe('empate');
  });
});

describe('quién es ya cliente', () => {
  const k = clientKeys([{ email: 'Hola@Clinica.es', billing_email: 'facturas@clinica.es', phone_whatsapp: '+34 612 000 111' }], ['conv-1']);
  it('por correo, por teléfono o por su conversación; nunca por el nombre', () => {
    expect(isClient(lead({ emails: ['hola@clinica.es'] }), k)).toBe(true);
    expect(isClient(lead({ emails: ['FACTURAS@clinica.es'] }), k)).toBe(true);
    expect(isClient(lead({ emails: [], phone_e164: '+34612000111' }), k)).toBe(true);
    expect(isClient(lead({ emails: ['x@y.es'], seq: { wa_report: { conv_id: 'conv-1' } } as any }), k)).toBe(true);
    expect(isClient(lead({ name: 'Clínica', emails: ['otra@otra.es'], phone_e164: '+34952111222' }), k)).toBe(false);
    expect(isClient(lead({ emails: [], phone_e164: '' }), clientKeys([{ phone_whatsapp: '' }]))).toBe(false);
  });
  it('quien ya era cliente antes de encontrarlo no cuenta como conseguido', () => {
    const kk = clientKeys([{ email: 'ya@era.es', created_at: '2026-12-10T10:00:00Z' }, { email: 'nuevo@es.es', created_at: '2026-12-20T10:00:00Z' }]);
    const antes = lead({ emails: ['ya@era.es'], created_at: '2026-12-17T10:00:00Z' } as any), despues = lead({ emails: ['nuevo@es.es'], created_at: '2026-12-17T10:00:00Z' } as any);
    expect(clientMatch(antes, kk)).toBe('before');
    expect(clientMatch(despues, kk)).toBe('won');
    expect(clientMatch(lead({ emails: ['nadie@x.es'] }), kk)).toBeNull();
    const f = funnelOf([{ ...antes, was_client: true }, { ...despues, client: true }]);
    expect([f.clients, f.were_clients, f.appointments]).toEqual([1, 1, 1]);
  });
});

describe('resultados por correo', () => {
  it('dice a cuántos salió cada uno y tras cuál respondieron', () => {
    const steps = [{ id: 'a', channel: 'email', subject: 'Uno' }, { id: 'b', channel: 'email', subject: 'Dos' }];
    const r = stepResults(steps, [
      lead({ seq: { sent: [sent('a')], replied_at: 'x' } }),
      lead({ seq: { sent: [sent('a'), sent('b')], replied_at: 'x' } }),
      lead({ seq: { sent: [sent('a'), sent('b')] } }),
    ]);
    expect(r).toEqual([{ n: 1, subject: 'Uno', sent: 3, replied_after: 1 }, { n: 2, subject: 'Dos', sent: 2, replied_after: 1 }]);
  });
});

describe('cambios propuestos a una campaña en marcha', () => {
  const sequence = cleanSequence({ link: 'https://x.es/wa/correo', steps: [
    { id: 'aaaaaaaa', channel: 'email', subject: 'Una duda sobre {{negocio}}', body: 'Hola. He visto vuestra web y tengo una duda.\n\n{{enlace}}' },
    { id: 'bbbbbbbb', channel: 'email', wait_days: 3, subject: 'Por si se pasó', body: 'Te escribí hace unos días por lo del WhatsApp.' },
    { id: 'cccccccc', channel: 'whatsapp', wait_days: 4, template: 'aviso', params: [] },
  ] }, null);
  const seq = { id: '11111111-1111-4111-8111-111111111111', name: 'Wayp · A', sequence };
  const consejo = { schwartz: 'Todavía no saben que pierden citas: hay que empezar por lo que ya notan.', handley: 'Una carta corta a una sola persona, con palabras de calle.', godin: 'Dar primero el dato que hemos visto, sin pedir nada a cambio.', halbert: 'Una sola petición clara y concreta al final del correo.', pautas: ['Frases cortas', 'Un dato visto', 'Una petición'] };
  const ok = { motivo: 'Nadie ha pulsado el enlace: el asunto no dice de qué va.', consejo, mensajes: [{ numero: 1, asunto: '¿Quién contesta el WhatsApp de {{negocio}}?', cuerpo: 'Hola. He escrito al WhatsApp de vuestra web y nadie contestó.\n\n{{enlace}}' }] };

  it('cambia solo el texto de los correos indicados y conserva el resto', () => {
    const r = checkReview(ok, seq, false) as any;
    expect(r.review).toMatchObject({ seq_id: seq.id, enough: false, changes: [{ n: 1, before: { subject: 'Una duda sobre {{negocio}}' }, after: { subject: '¿Quién contesta el WhatsApp de {{negocio}}?' } }] });
    expect(r.steps.map((s: any) => s.id)).toEqual(['aaaaaaaa', 'bbbbbbbb', 'cccccccc']);
    expect(r.steps[1]).toMatchObject({ subject: 'Por si se pasó', wait_days: 3 });
  });
  it('sin consejo completo o sin motivo no hay propuesta', () => {
    expect(checkReview({ ...ok, consejo: { ...consejo, godin: 'corto' } }, seq, true)).toHaveProperty('error');
    expect(checkReview({ ...ok, motivo: 'porque sí' }, seq, true)).toHaveProperty('error');
  });
  it('no toca plantillas de WhatsApp, mensajes que no existen ni textos idénticos o con variables inventadas', () => {
    expect((checkReview({ ...ok, mensajes: [{ numero: 3, asunto: 'x', cuerpo: 'y' }] }, seq, true) as any).error).toMatch(/plantilla/);
    expect((checkReview({ ...ok, mensajes: [{ numero: 7, asunto: 'x', cuerpo: 'y' }] }, seq, true) as any).error).toMatch(/no tiene mensaje/);
    expect((checkReview({ ...ok, mensajes: [{ numero: 2, asunto: 'Por si se pasó', cuerpo: 'Te escribí hace unos días por lo del WhatsApp.' }] }, seq, true) as any).error).toMatch(/iguales/);
    expect((checkReview({ ...ok, mensajes: [{ numero: 2, asunto: 'Hola {{dueno}}', cuerpo: 'Te escribí hace unos días por lo del WhatsApp.' }] }, seq, true) as any).error).toMatch(/dueno/);
  });
  it('el registro de cambios se conserva al guardar desde la pantalla y no admite basura', () => {
    const withLog = cleanSequence({ ...sequence, log: [{ at: '2026-12-22T10:00:00Z', by: 'yo', reason: 'asunto', steps: [1, 99], emailed: 40, replied: 2 }, { at: 'nada' }] }, null);
    expect(withLog.log).toEqual([{ at: '2026-12-22T10:00:00.000Z', by: 'yo', reason: 'asunto', steps: [1], emailed: 40, replied: 2 }]);
    expect(cleanSequence({ steps: sequence.steps, link: sequence.link }, withLog).log).toHaveLength(1);
    expect(cleanLog(undefined)).toEqual([]);
  });
});
