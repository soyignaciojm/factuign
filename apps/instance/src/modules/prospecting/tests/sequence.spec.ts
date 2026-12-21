import { cleanSequence, nextAction, buildEmail, fillVars, inSendWindow, isAutomatedHit, matchReplies, seqSummary, asksToStop, withProspectMark, prospectMark, type SeqState } from '../sequence.util';
import { SequenceService } from '../sequence.service';

const mail = (o: any = {}) => ({ channel: 'email', subject: 'Una idea para {{negocio}}', body: 'Hola, he visto {{negocio}} en {{ciudad}}.\n\nTe dejo esto: {{enlace}}', ...o });

describe('secuencia: validación', () => {
  it('acepta una secuencia normal y fija las esperas', () => {
    const s = cleanSequence({ link: 'https://ejemplo.es/demo', steps: [mail({ wait_days: 5 }), mail({ wait_days: 0, when: 'sin_clic' }), mail({ wait_days: 4, when: 'clic' })] });
    expect(s.steps.map(x => x.wait_days)).toEqual([0, 3, 4]);
    expect(s.steps.map(x => x.when)).toEqual(['siempre', 'sin_clic', 'clic']);
    expect(s.daily_limit).toBe(20);
  });
  it('rechaza lo que no puede funcionar', () => {
    expect(() => cleanSequence({ steps: [mail()] })).toThrow(/no has indicado a qué página/);
    expect(() => cleanSequence({ link: 'http://x.es', steps: [mail()] })).toThrow(/https/);
    expect(() => cleanSequence({ link: 'https://x.es', steps: [mail({ when: 'clic' })] })).toThrow(/primer mensaje/);
    expect(() => cleanSequence({ steps: [mail({ body: 'Hola, te escribo por una cosa concreta.' }), mail({ body: 'Segundo correo sin enlace alguno.', when: 'sin_clic' })] })).toThrow(/decidir por clic/);
    expect(() => cleanSequence({ steps: [mail({ body: 'Hola {{nombre}}, te escribo por una cosa.' })] })).toThrow(/no conozco \{\{nombre\}\}/);
    expect(() => cleanSequence({ steps: [{ channel: 'whatsapp', template: 'Mala Plantilla' }] })).toThrow(/plantilla/);
    expect(() => cleanSequence({ steps: Array(7).fill(mail({ body: 'Texto suficientemente largo para valer.' })) })).toThrow(/Como mucho/);
  });
  it('conserva la pausa si no se dice nada', () => {
    expect(cleanSequence({ steps: [] }, { paused: true }).paused).toBe(true);
    expect(cleanSequence({ steps: [], paused: false }, { paused: true }).paused).toBe(false);
  });
});

describe('secuencia: qué toca', () => {
  const seq = cleanSequence({ link: 'https://x.es', steps: [mail(), mail({ wait_days: 3, when: 'sin_clic' }), { channel: 'whatsapp', template: 'hola_negocio', wait_days: 2, params: ['{{negocio}}'] }] });
  const t0 = Date.parse('2026-12-14T10:00:00Z'), DAY = 86_400_000;
  const st = (o: Partial<SeqState> = {}): SeqState => ({ enrolled_at: new Date(t0).toISOString(), step: 0, last_sent_at: null, sent: [], skipped: [], ...o });
  const all = { hasEmail: true, hasPhone: true, waConsent: true };

  it('el primero sale al entrar; el segundo espera sus días', () => {
    expect(nextAction(seq, st(), t0, all)).toMatchObject({ type: 'send', index: 0 });
    const after = st({ step: 1, last_sent_at: new Date(t0).toISOString() });
    expect(nextAction(seq, after, t0 + DAY, all)).toEqual({ type: 'wait', at: t0 + 3 * DAY });
    expect(nextAction(seq, after, t0 + 3 * DAY, all)).toMatchObject({ type: 'send', index: 1 });
  });
  it('si pulsó el enlace, el recordatorio de «no pulsó» se salta', () => {
    const after = st({ step: 1, last_sent_at: new Date(t0).toISOString(), clicked_at: new Date(t0 + DAY).toISOString() });
    expect(nextAction(seq, after, t0 + 3 * DAY, all)).toMatchObject({ type: 'skip', reason: 'Ya pulsó el enlace' });
  });
  it('WhatsApp solo con permiso y con móvil; correo solo con correo', () => {
    const wa = st({ step: 2, last_sent_at: new Date(t0).toISOString() });
    expect(nextAction(seq, wa, t0 + 2 * DAY, { ...all, waConsent: false })).toMatchObject({ type: 'skip', reason: 'No ha dado permiso para WhatsApp' });
    expect(nextAction(seq, wa, t0 + 2 * DAY, { ...all, hasPhone: false })).toMatchObject({ type: 'skip', reason: 'No tiene móvil' });
    expect(nextAction(seq, wa, t0 + 2 * DAY, all)).toMatchObject({ type: 'send', index: 2 });
    expect(nextAction(seq, st(), t0, { ...all, hasEmail: false })).toMatchObject({ type: 'skip', reason: 'No tiene correo' });
    expect(nextAction(seq, st({ step: 3 }), t0, all)).toEqual({ type: 'done' });
  });
});

describe('secuencia: correo, horario y máquinas', () => {
  it('monta el correo con el enlace, la baja y sin dejar pasar HTML', () => {
    const m = buildEmail({ body: 'Hola <b>{{negocio}}</b>\n\nMira: {{enlace}}', lead: { name: 'Clínica <Sol>' }, linkUrl: 'https://f.es/api/p/c/abc', linkText: 'Ver', unsubUrl: 'https://f.es/api/p/baja/abc', pixelUrl: 'https://f.es/api/p/o/abc.gif' });
    expect(m.html).toContain('&lt;b&gt;Clínica &lt;Sol&gt;&lt;/b&gt;');
    expect(m.html).toContain('<a href="https://f.es/api/p/c/abc"');
    expect(m.html).toContain('https://f.es/api/p/baja/abc');
    expect(m.text).toContain('Ver: https://f.es/api/p/c/abc');
    expect(m.text).toContain('no te escriba más');
    expect(fillVars('{{ negocio }} · {{tipo}}', { name: 'A', category: 'Dentista' })).toBe('A · dentista');
  });
  it('solo de lunes a viernes de 9 a 19 (hora de Madrid)', () => {
    expect(inSendWindow(new Date('2026-12-14T09:30:00Z'))).toBe(true);    // lunes 10:30
    expect(inSendWindow(new Date('2026-12-14T07:30:00Z'))).toBe(false);   // lunes 8:30
    expect(inSendWindow(new Date('2026-12-14T18:30:00Z'))).toBe(false);   // lunes 19:30
    expect(inSendWindow(new Date('2026-12-12T10:00:00Z'))).toBe(false);   // sábado
  });
  it('un clic de un filtro de correo no cuenta', () => {
    const chrome = 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131 Safari/537.36';
    expect(isAutomatedHit(chrome, 30_000)).toBe(true);
    expect(isAutomatedHit(chrome, 600_000)).toBe(false);
    expect(isAutomatedHit('Barracuda Sentinel (EE)', 600_000)).toBe(true);
    expect(isAutomatedHit('', 600_000)).toBe(true);
  });
  it('reconoce quién ha contestado', () => {
    const leads = [
      { id: 'a', emails: ['info@clinicasol.es'], domain: 'clinicasol.es', first_sent_at: '2026-12-14T10:00:00Z' },
      { id: 'b', emails: ['pelu.marta@gmail.com'], domain: '', first_sent_at: '2026-12-14T10:00:00Z' },
      { id: 'c', emails: ['hola@fisio.es'], domain: 'fisio.es', first_sent_at: '2026-12-14T10:00:00Z' },
    ];
    const hits = matchReplies(leads, [
      { from: [{ address: 'Recepcion@ClinicaSol.es' }], date: '2026-12-15T09:00:00Z' },   // otra dirección del mismo dominio
      { from: [{ address: 'otra.persona@gmail.com' }], date: '2026-12-15T09:00:00Z' },    // gmail de otro: no es Marta
      { from: [{ address: 'hola@fisio.es' }], date: '2026-12-13T09:00:00Z' },             // anterior al envío
      { from: [{ address: 'mailer-daemon@fisio.es' }], date: '2026-12-15T09:00:00Z' },    // rebote
    ]);
    expect([...hits.keys()]).toEqual(['a']);
  });
  it('una respuesta automática no cuenta, y la de una persona que llega después sí', () => {
    const lead = { id: 'a', emails: ['info@sol.es'], domain: 'sol.es', first_sent_at: '2026-12-14T10:00:00Z' };
    const auto = { from: [{ address: 'info@sol.es' }], date: '2026-12-14T10:00:05Z', auto: true }, real = { from: [{ address: 'info@sol.es' }], date: '2026-12-15T09:00:00Z' };
    expect(matchReplies([lead], [auto]).size).toBe(0);
    expect(matchReplies([lead], [auto, real], true).get('a')).toBe('2026-12-14T10:00:05.000Z');
    expect(matchReplies([lead], [auto, real]).get('a')).toBe('2026-12-15T09:00:00.000Z');
    expect(matchReplies([{ ...lead, ignore_until: '2026-12-15T10:00:00Z' }], [real]).size).toBe(0);
  });
  it('resume sin llamar «leído» a una apertura', () => {
    const s = seqSummary([
      { seq_state: 'activo', seq: { sent: [{ channel: 'email' }], opened_at: 'x' } as any },
      { seq_state: 'parado', seq: { sent: [{ channel: 'email' }, { channel: 'whatsapp' }], replied_at: 'x', stopped_reason: 'respuesta' } as any },
      { seq_state: 'parado', seq: { sent: [], stopped_reason: 'baja' } as any },
      { seq_state: null },
    ]);
    expect(s).toMatchObject({ total: 3, active: 1, stopped: 2, emails: 2, whatsapps: 1, opened_approx: 1, replied: 1, unsubscribed: 1 });
  });
});

/* ── Motor completo con una base de datos en memoria ── */
function memDb(tables: Record<string, any[]>) {
  const from = (table: string) => {
    const rows = (tables[table] ??= []);
    const f: ((r: any) => boolean)[] = [];
    let op: 'select' | 'update' | 'insert' | 'delete' = 'select', patch: any = null, single = false, head = false, lim = Infinity;
    const run = () => {
      if (op === 'insert') { const add = Array.isArray(patch) ? patch : [patch]; rows.push(...add); return { data: single ? add[0] : add, error: null }; }
      const hit = rows.filter(r => f.every(fn => fn(r)));
      if (op === 'update') hit.forEach(r => Object.assign(r, patch));
      if (op === 'delete') { hit.forEach(r => rows.splice(rows.indexOf(r), 1)); return { data: null, error: null }; }
      if (head) return { data: null, count: hit.length, error: null };
      const out = hit.slice(0, lim).map(r => ({ ...r }));
      return { data: single ? (out[0] ?? null) : out, error: null };
    };
    const c: any = {
      select: (_c?: string, o?: any) => { if (o?.head) head = true; return c; },
      update: (p: any) => { op = 'update'; patch = p; return c; }, insert: (p: any) => { op = 'insert'; patch = p; return c; }, delete: () => { op = 'delete'; return c; },
      eq: (k: string, v: any) => { f.push(r => r[k] === v); return c; }, in: (k: string, v: any[]) => { f.push(r => v.includes(r[k])); return c; },
      is: (k: string, v: any) => { f.push(r => (r[k] ?? null) === v); return c; }, not: (k: string) => { f.push(r => (r[k] ?? null) !== null); return c; },
      lte: (k: string, v: any) => { f.push(r => r[k] != null && r[k] <= v); return c; }, gte: (k: string, v: any) => { f.push(r => r[k] != null && r[k] >= v); return c; },
      order: () => c, limit: (n: number) => { lim = n; return c; }, range: () => c, maybeSingle: () => { single = true; return c; }, single: () => { single = true; return c; },
      then: (ok: any, ko: any) => Promise.resolve(run()).then(ok, ko),
    };
    return c;
  };
  return { from } as any;
}

describe('secuencia: motor', () => {
  const S1 = '11111111-1111-4111-8111-111111111111';
  const uid = (k: string) => `00000000-0000-4000-8000-${k.padStart(12, '0').replace(/[^0-9a-f]/g, 'a')}`;
  const lead = (o: any) => ({ tenant_id: 't1', campaign_id: 'c1', stage: 'interesado', emails: [`${o.id}@negocio.es`], phone_e164: '+34612000001', domain: `${o.id}.es`, place_id: o.id, history: [], seq_state: null, seq: null, seq_next_at: null, seq_token: null, seq_id: null, wa_consent_at: null, city: 'Benalmádena', category: 'Dentista', ...o, id: uid(o.id) });
  const setup = (leads: any[], seqDto: any = { link: 'https://x.es/demo', steps: [mail(), mail({ wait_days: 3, when: 'sin_clic', subject: 'Por si no lo viste' }), { channel: 'whatsapp', template: 'hola_negocio', wait_days: 2 }] }, extra: Record<string, any[]> = {}) => {
    const tables: Record<string, any[]> = { prospect_sequences: [{ id: S1, tenant_id: 't1', name: 'Dentistas', definition: cleanSequence(seqDto) }], prospect_leads: leads, prospect_suppression: [], tenants: [{ id: 't1', email: 'yo@yo.es' }], ...extra };
    const sent: any[] = [], notices: any[] = [], wa: any[] = [];
    const notifications = { sendProspectEmail: jest.fn(async (m: any) => { sent.push(m); return { ok: true, messageId: `<${sent.length}@x>` }; }), sendProspectNoticeEmail: jest.fn(async (n: any) => { notices.push(n); }) };
    const inbox = { inboundHooks: [] as any[], getOrCreateConversation: jest.fn(async () => ({ id: 'conv1' })), sendTemplateFull: jest.fn(async (...a: any[]) => { wa.push(a); }) };
    const svc = new SequenceService(memDb(tables), notifications as any, inbox as any, { listApprovedTemplates: async () => [] } as any, { mailbox: async () => ({ messages: [] }) } as any);
    return { svc, tables, sent, notices, wa, notifications };
  };
  beforeAll(() => { process.env.PROSPECTING = 'on'; process.env.APP_URL = 'https://f.es'; process.env.SMTP_HOST = 'smtp.x'; process.env.SMTP_USER = 'u'; });
  const mon = new Date('2026-12-14T10:00:00Z'), DAY = 86_400_000;

  it('sin confirmar no cambia nada y enseña a quién iría y los textos', async () => {
    const { svc, tables } = setup([lead({ id: 'a', name: 'Clínica A' }), lead({ id: 'b', name: 'Clínica B', emails: [] }), lead({ id: 'c', name: 'Clínica C', stage: 'no_interesado' })]);
    const r = await svc.enroll('t1', S1, { ids: tables.prospect_leads.map(l => l.id) }, 'yo');
    expect(r.done).toBe(false);
    expect(r.will).toBe(1);
    expect(r.excluded.map(e => e.reason)).toEqual(['No tiene correo', 'Está cerrado (cita, no interesado o descartado)']);
    expect(r.preview[0].subject).toBe('Una idea para Clínica A');
    expect(tables.prospect_leads.every(l => l.seq_state === null)).toBe(true);
  });

  it('una respuesta automática no para la campaña ni avisa; la de una persona sí, y se puede corregir', async () => {
    const { svc, tables, notices } = setup([lead({ id: 'a', name: 'Clínica A' })]);
    await svc.enroll('t1', S1, { ids: [uid('a')], confirm: true }, 'yo');
    const l = () => tables.prospect_leads[0];
    const sentAt = new Date(Date.now() - 3_600_000).toISOString();
    Object.assign(l(), { seq_last_sent_at: sentAt, seq: { ...l().seq, step: 1, last_sent_at: sentAt, sent: [{ step_id: 'x', channel: 'email', at: sentAt, to: 'a@negocio.es' }] } });
    const messages: any[] = [{ from: [{ address: 'a@negocio.es' }], date: new Date(Date.now() - 3_595_000).toISOString(), auto: true }];
    (svc as any).mail = { mailbox: async () => ({ messages }) };
    await svc.checkReplies(); await svc.checkReplies();
    expect(l().seq_state).toBe('activo');
    expect(l().seq.replied_at).toBeUndefined();
    expect(l().seq.auto_reply_at).toBeTruthy();
    expect(l().history.filter((h: any) => /automática/.test(h.note))).toHaveLength(1);
    expect(notices).toHaveLength(0);
    await expect(svc.resumeLead('t1', l().id, 'yo')).rejects.toThrow('Solo se puede');

    messages.push({ from: [{ address: 'a@negocio.es' }], date: new Date(Date.now() - 60_000).toISOString(), auto: false });
    await svc.checkReplies();
    expect(l().seq_state).toBe('parado');
    expect(notices).toHaveLength(1);

    await svc.resumeLead('t1', l().id, 'yo');
    expect(l().seq_state).toBe('activo');
    expect(l().seq.replied_at).toBeUndefined();
    expect(Date.parse(l().seq_next_at)).toBe(Date.parse(sentAt) + 3 * DAY); // los tres días de siempre desde el último correo
    await svc.checkReplies(); // ese mismo mensaje sigue en el buzón: ya no cuenta
    expect(l().seq_state).toBe('activo');
  });

  it('no mete a quien está en la lista de no molestar', async () => {
    const { svc, tables } = setup([lead({ id: 'a', name: 'A' })], undefined, { prospect_suppression: [{ tenant_id: 't1', email: 'a@negocio.es', reason: 'baja' }] });
    const r = await svc.enroll('t1', S1, { stage: 'interesado', confirm: true }, 'yo');
    expect(r.will).toBe(0);
    expect(tables.prospect_leads[0].seq_state).toBeNull();
  });

  it('envía, espera, salta según el clic y respeta el permiso de WhatsApp', async () => {
    const { svc, tables, sent, wa } = setup([lead({ id: 'a', name: 'Clínica A' })]);
    await svc.enroll('t1', S1, { ids: [uid('a')], confirm: true }, 'yo');
    const l = tables.prospect_leads[0];
    expect(l.seq_state).toBe('activo');
    expect(l.seq_token).toMatch(/^[0-9a-f]{32}$/);
    l.seq_next_at = mon.toISOString(); l.seq.enrolled_at = mon.toISOString();

    expect(await svc.runDue(mon)).toBe(1);
    expect(sent[0].to).toBe('a@negocio.es');
    expect(sent[0].html).toContain(`/api/p/c/${l.seq_token}`);
    expect(sent[0].unsubUrl).toBe(`https://f.es/api/p/baja/${l.seq_token}`);
    expect(await svc.runDue(new Date(mon.getTime() + DAY))).toBe(0);      // todavía no toca

    // Pulsa el enlace (una persona, horas después): el recordatorio de «no pulsó» ya no sale.
    l.seq.last_sent_at = new Date(Date.now() - 3 * 3600_000).toISOString();
    expect(await svc.click(l.seq_token, 'Mozilla/5.0 Chrome/131 Safari/537.36')).toBe('https://x.es/demo');
    expect(l.seq.clicked_at).toBeTruthy();
    l.seq.last_sent_at = mon.toISOString(); l.seq_next_at = new Date(mon.getTime() + 3 * DAY).toISOString();
    expect(await svc.runDue(new Date(mon.getTime() + 3 * DAY))).toBe(0);
    expect(sent).toHaveLength(1);
    expect(l.seq.skipped.map((s: any) => s.reason)).toEqual(['Ya pulsó el enlace', 'No ha dado permiso para WhatsApp']);
    expect(l.seq_state).toBe('terminado');
    expect(wa).toHaveLength(0);
  });

  it('con permiso, la plantilla de WhatsApp sale', async () => {
    const { svc, tables, wa } = setup([lead({ id: 'a', name: 'Clínica A', wa_consent_at: 'x' })], { steps: [mail({ body: 'Hola, te escribo por una cosa concreta.' }), { channel: 'whatsapp', template: 'hola_negocio', wait_days: 1, params: ['{{negocio}}'] }] });
    await svc.enroll('t1', S1, { ids: [uid('a')], confirm: true }, 'yo');
    const l = tables.prospect_leads[0];
    l.seq_next_at = mon.toISOString(); l.seq.enrolled_at = mon.toISOString();
    await svc.runDue(mon);
    l.seq.last_sent_at = mon.toISOString(); l.seq_next_at = new Date(mon.getTime() + DAY).toISOString();
    expect(await svc.runDue(new Date(mon.getTime() + DAY))).toBe(1);
    expect(wa[0].slice(2)).toEqual(['hola_negocio', { params: ['Clínica A'] }]);
    expect(l.seq_state).toBe('terminado');
  });

  it('tope diario, pausa y envíos espaciados', async () => {
    const many = Array.from({ length: 5 }, (_, i) => lead({ id: `n${i}`, name: `N${i}` }));
    const { svc, tables, sent } = setup(many, { daily_limit: 4, steps: [mail({ body: 'Hola, te escribo por una cosa concreta.' })] });
    await svc.enroll('t1', S1, { stage: 'interesado', confirm: true }, 'yo');
    tables.prospect_leads.forEach(l => { l.seq_next_at = mon.toISOString(); l.seq.enrolled_at = mon.toISOString(); });
    await svc.pause('t1', S1, true);
    expect(await svc.runDue(mon)).toBe(0);
    await svc.pause('t1', S1, false);
    expect(await svc.runDue(mon)).toBe(3);        // como mucho 3 por pasada
    expect(await svc.runDue(mon)).toBe(1);        // el cuarto; el quinto se queda para mañana
    expect(await svc.runDue(mon)).toBe(0);
    expect(sent).toHaveLength(4);
  });

  it('un fallo de envío para ese negocio y avisa; no reintenta', async () => {
    const { svc, tables, notifications, notices } = setup([lead({ id: 'a', name: 'A' })], { steps: [mail({ body: 'Hola, te escribo por una cosa concreta.' })] });
    notifications.sendProspectEmail.mockResolvedValueOnce({ ok: false, error: 'buzón lleno' } as any);
    await svc.enroll('t1', S1, { ids: [uid('a')], confirm: true }, 'yo');
    tables.prospect_leads[0].seq_next_at = mon.toISOString(); tables.prospect_leads[0].seq.enrolled_at = mon.toISOString();
    expect(await svc.runDue(mon)).toBe(0);
    expect(tables.prospect_leads[0].seq_state).toBe('parado');
    expect(notices[0].kind).toBe('error');
    expect(await svc.runDue(mon)).toBe(0);
    expect(notifications.sendProspectEmail).toHaveBeenCalledTimes(1);
  });

  it('la baja lo saca, lo mete en no molestar y no se repite; un clic de máquina no cuenta', async () => {
    const { svc, tables, notices } = setup([lead({ id: 'a', name: 'A' })], { link: 'https://x.es', steps: [mail()] });
    await svc.enroll('t1', S1, { ids: [uid('a')], confirm: true }, 'yo');
    const l = tables.prospect_leads[0];
    l.seq_next_at = mon.toISOString(); l.seq.enrolled_at = mon.toISOString();
    expect(await svc.runDue(mon)).toBe(1);
    expect(await svc.click(l.seq_token, 'Mozilla/5.0 Chrome/131')).toBe('https://x.es');   // recién enviado: es el filtro del correo
    expect(l.seq.clicked_at).toBeUndefined();
    expect(await svc.unsubInfo(l.seq_token)).toEqual({ name: 'A', done: false });
    expect(await svc.unsubscribe(l.seq_token)).toBe(true);
    expect(await svc.unsubscribe(l.seq_token)).toBe(true);
    expect(l.stage).toBe('no_interesado');
    expect(l.seq.stopped_reason).toBe('baja');
    expect(tables.prospect_suppression).toHaveLength(1);
    expect(tables.prospect_suppression[0]).toMatchObject({ email: 'a@negocio.es', reason: 'baja', place_id: 'a' });
    expect(notices.filter(n => n.kind === 'unsub')).toHaveLength(1);
    expect(await svc.unsubscribe('nada')).toBe(false);
  });

  it('las campañas son fichas propias: se crean vacías, se listan, sirven para negocios de cualquier búsqueda y se borran', async () => {
    const { svc, tables } = setup([lead({ id: 'a', name: 'A', campaign_id: 'c1' }), lead({ id: 'b', name: 'B', campaign_id: 'c2' })], { steps: [mail()], link: 'https://x.es' });
    await expect(svc.create('t1', { name: ' ' })).rejects.toThrow(/nombre/);
    const made = await svc.create('t1', { name: 'Fisios: agenda' });
    expect(made.sequence.steps).toHaveLength(0);
    await expect(svc.enroll('t1', made.id, { ids: [uid('a')] }, 'yo')).rejects.toThrow(/ningún mensaje/);
    await expect(svc.get('t2', made.id)).rejects.toThrow();                  // de otro negocio: no existe
    await svc.save('t1', made.id, { name: 'Fisios', steps: [mail({ body: 'Hola, te escribo por una cosa concreta.' })] });
    expect(tables.prospect_sequences.find(q => q.id === made.id).name).toBe('Fisios');

    const r = await svc.enroll('t1', S1, { ids: [uid('a'), uid('b')], confirm: true }, 'yo');
    expect(r.will).toBe(2);                                                   // dos búsquedas distintas, la misma campaña
    expect(tables.prospect_leads.every(l => l.seq_id === S1 && l.seq_state === 'activo')).toBe(true);
    const again = await svc.enroll('t1', made.id, { ids: [uid('a')] }, 'yo');
    expect(again.excluded[0].reason).toBe('Ya está en otra campaña');

    const list = await svc.list('t1');
    expect(list.map(q => [q.name, q.steps, q.total]).sort()).toEqual([['Dentistas', 1, 2], ['Fisios', 1, 0]]);

    expect((await svc.remove('t1', S1)).stopped).toBe(2);
    expect(tables.prospect_sequences.map(q => q.name)).toEqual(['Fisios']);
    expect(tables.prospect_leads.every(l => l.seq_state === 'parado')).toBe(true);
  });

  it('quien terminó una campaña puede entrar en otra distinta, pero no repetir la misma', async () => {
    const { svc, tables } = setup([lead({ id: 'a', name: 'A' })], { steps: [mail({ body: 'Hola, te escribo por una cosa concreta.' })] });
    await svc.enroll('t1', S1, { ids: [uid('a')], confirm: true }, 'yo');
    const l = tables.prospect_leads[0];
    l.seq_next_at = mon.toISOString(); l.seq.enrolled_at = mon.toISOString();
    await svc.runDue(mon);
    expect(l.seq_state).toBe('terminado');
    expect((await svc.enroll('t1', S1, { ids: [uid('a')], confirm: true }, 'yo')).excluded[0].reason).toBe('Ya pasó por esta campaña');
    const other = await svc.create('t1', { name: 'Segunda', steps: [mail({ subject: 'Otra cosa', body: 'Hola, te escribo por otra cosa distinta.' })] });
    const r = await svc.enroll('t1', other.id, { ids: [uid('a')], confirm: true }, 'yo');
    expect(r.done).toBe(true);
    expect(l).toMatchObject({ seq_id: other.id, seq_state: 'activo' });
    expect(l.seq.sent).toHaveLength(0);
  });
});

describe('asksToStop', () => {
  it('reconoce quien pide que no le escriban más', () => {
    for (const t of ['Dejad de mandarme correos, no me interesa', 'No me escribáis más', 'no quiero recibir más correos', 'Quiero darme de baja', 'Borradme de vuestra lista', 'no nos envíen más nada'])
      expect(asksToStop(t)).toBe(true);
  });
  it('no confunde una respuesta normal con una baja', () => {
    for (const t of ['Hola, me ha llegado un correo vuestro', 'No me interesa, gracias', '¿Cuánto cuesta?', 'No me habéis mandado el enlace', 'Escribidme mañana', ''])
      expect(asksToStop(t)).toBe(false);
  });
});

describe('señal del negocio en el botón del correo', () => {
  const T = 'a'.repeat(32), APP = 'https://app.example';
  it('se añade solo a nuestra página de WhatsApp y se lee de vuelta', () => {
    const out = withProspectMark(`${APP}/wa/correo`, T, `${APP}/`);
    expect(out).toBe(`${APP}/wa/correo?utm_content=p-${T}`);
    expect(prospectMark(new URL(out).searchParams.get('utm_content'))).toBe(T);
    expect(withProspectMark(`${APP}/wa/correo?utm_source=x`, T, APP)).toContain('utm_source=x');
  });
  it('no toca otras webs ni acepta señales raras', () => {
    expect(withProspectMark('https://otra.example/wa/correo', T, APP)).toBe('https://otra.example/wa/correo');
    expect(withProspectMark(`${APP}/wa/correo`, 'corta', APP)).toBe(`${APP}/wa/correo`);
    for (const v of ['', 'linkedin', `p-${T}x`, 'p-ZZZ', null]) expect(prospectMark(v)).toBe('');
  });
});

import { scheduleWaReport, afterWaReport, isWhatsappLink } from '../sequence.util';
describe('informe de la conversación de WhatsApp', () => {
  const t0 = Date.parse('2026-12-19T10:00:00Z'), min = 60_000;
  it('el primero sale a los 3 minutos y no se mueve aunque siga escribiendo', () => {
    const a = scheduleWaReport(undefined, 'c1', t0);
    expect(a.kind).toBe('inicio'); expect(Date.parse(a.due_at!)).toBe(t0 + 3 * min);
    const b = scheduleWaReport(a, 'c1', t0 + min);
    expect(b.due_at).toBe(a.due_at);
  });
  it('tras el primero queda el resumen a los 15 minutos, y cada mensaje lo retrasa', () => {
    const sent = afterWaReport(scheduleWaReport(undefined, 'c1', t0), 4, true, t0 + 3 * min);
    expect(sent.kind).toBe('resumen'); expect(sent.reported_msgs).toBe(4); expect(Date.parse(sent.due_at!)).toBe(t0 + 18 * min);
    const again = scheduleWaReport(sent, 'c1', t0 + 10 * min);
    expect(Date.parse(again.due_at!)).toBe(t0 + 25 * min);
    expect(afterWaReport(again, 9, true, t0 + 25 * min).due_at).toBeNull();
  });
  it('si vuelve a escribir horas después empieza otro informe', () => {
    const done = { conv_id: 'c1', last_in_at: '', due_at: null, kind: 'resumen' as const, reported_at: new Date(t0).toISOString(), reported_msgs: 9 };
    expect(scheduleWaReport(done, 'c1', t0 + 5 * 3_600_000).kind).toBe('inicio');
  });
  it('reconoce un enlace que lleva a WhatsApp', () => {
    expect(isWhatsappLink('https://app.test/wa/correo', 'https://app.test')).toBe(true);
    expect(isWhatsappLink('https://wa.me/34600000000', 'https://app.test')).toBe(true);
    expect(isWhatsappLink('https://ejemplo.es/demo', 'https://app.test')).toBe(false);
  });
});
