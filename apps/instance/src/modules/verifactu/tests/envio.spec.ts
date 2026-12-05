import { BadRequestException } from '@nestjs/common';
import { VerifactuService } from '../verifactu.service';
import { InvoicesService } from '../../invoices/invoices.service';
import { SupabaseService } from '../../../common/supabase.service';
import { fakeSupabase } from '../../whatsapp/tests/fake-supabase';
import { altaXml, endpoint, parseResponse, requestXml } from '../xml';
import { verifyChain } from '../registro';
import type { StoredCert } from '../cert';

/**
 * Envío a la Agencia Tributaria con el servicio simulado: orden, espera entre envíos, reintentos,
 * rechazos y su corrección. Que el XML cumple los esquemas oficiales se comprueba aparte (xmllint).
 */
const T = 'aaaaaaaa-0000-4000-8000-000000000001';
const CERT: StoredCert = { key: 'K', cert: 'C', subject: 'TALLERES PRUEBA SL', nif: 'B12345674', issuer: 'AC', valid_from: '2026-01-01T00:00:00Z', valid_to: '2029-01-01T00:00:00Z', seal: false, uploaded_at: '2026-12-01T00:00:00Z' };

/** Respuesta del servicio para una petición: una línea por registro, con el estado que diga `decide`. */
function respond(xml: string, decide: (number: string, op: string) => { state: string; code?: string; message?: string; duplicate?: string } = () => ({ state: 'Correcto' }), wait = 60): string {
  const lines = [...xml.matchAll(/<sf:Registro(Alta|Anulacion)>[\s\S]*?<sf:NumSerieFactura(?:Anulada)?>([^<]+)</g)].map(([, op, number]) => {
    const d = decide(number, op);
    return `<tikR:RespuestaLinea><tikR:IDFactura><tik:IDEmisorFactura>B12345674</tik:IDEmisorFactura><tik:NumSerieFactura>${number}</tik:NumSerieFactura><tik:FechaExpedicionFactura>05-12-2026</tik:FechaExpedicionFactura></tikR:IDFactura>`
      + `<tikR:Operacion><tik:TipoOperacion>${op}</tik:TipoOperacion></tikR:Operacion><tikR:EstadoRegistro>${d.state}</tikR:EstadoRegistro>`
      + (d.code ? `<tikR:CodigoErrorRegistro>${d.code}</tikR:CodigoErrorRegistro><tikR:DescripcionErrorRegistro>${d.message}</tikR:DescripcionErrorRegistro>` : '')
      + (d.duplicate ? `<tikR:RegistroDuplicado><tik:IdPeticionRegistroDuplicado>1</tik:IdPeticionRegistroDuplicado><tik:EstadoRegistroDuplicado>${d.duplicate}</tik:EstadoRegistroDuplicado></tikR:RegistroDuplicado>` : '')
      + `</tikR:RespuestaLinea>`;
  });
  return `<?xml version="1.0"?><env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/"><env:Body><tikR:RespuestaRegFactuSistemaFacturacion xmlns:tikR="r" xmlns:tik="s"><tikR:CSV>A-CSV123</tikR:CSV>`
    + `<tikR:TiempoEsperaEnvio>${wait}</tikR:TiempoEsperaEnvio><tikR:EstadoEnvio>Correcto</tikR:EstadoEnvio>${lines.join('')}</tikR:RespuestaRegFactuSistemaFacturacion></env:Body></env:Envelope>`;
}
const FAULT = `<env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/"><env:Body><env:Fault><faultcode>env:Client</faultcode><faultstring>Codigo[4104].El NIF del titular en la cabecera no está identificado.</faultstring></env:Fault></env:Body></env:Envelope>`;

function setup(opts: { cert?: StoredCert | null; client?: Record<string, any> } = {}) {
  const fake = fakeSupabase({
    tenants: [{ id: T, name: 'Talleres Prueba SL', nif_cif: 'B12345674', country: 'ES', email: 'dueno@example.com', invoice_prefix: 'FAC', verifactu: { enabled: true, env: 'test' } }],
    clients: [{ id: 'c1', tenant_id: T, name: 'Ana Cliente', email: 'ana@example.com', nif_cif: '12345678Z', country: 'ES', ...opts.client }],
    invoices: [], verifactu_records: [], verifactu_chain: [{ tenant_id: T, wait_seconds: 60, last_send_at: null }], invoice_sequences: [],
  });
  fake.rpc = async (fn: string, a: any) => {
    if (fn === 'next_invoice_number') { const s = fake.db.invoice_sequences; let r = s.find((x: any) => x.type === a.p_type); if (!r) s.push(r = { type: a.p_type, last_number: 0 }); return { data: ++r.last_number, error: null }; }
    const recs = fake.db.verifactu_records;
    if (recs.length !== a.p_expected_seq) return { data: null, error: { message: 'CHAIN_MOVED' } };
    const inv = fake.db.invoices.find((r: any) => r.id === a.p_record.invoice_id);
    if (a.p_record.subsanacion) { recs.filter((r: any) => r.invoice_id === inv.id && r.kind === a.p_record.kind).forEach((r: any) => { r.superseded = true; }); inv.issue_snapshot = a.p_invoice.issue_snapshot; }
    else if (a.p_record.kind === 'alta') Object.assign(inv, a.p_invoice);
    else Object.assign(inv, { status: 'cancelled', annulled_at: 'x' });
    const rec = { ...a.p_record, id: `rec-${recs.length + 1}`, prev_huella: a.p_record.prev_huella || null, tenant_id: T, seq: recs.length + 1, status: 'pending', superseded: false, tries: 0, next_at: '2026-01-01T00:00:00Z' };
    recs.push(rec);
    return { data: rec, error: null };
  };
  const mail = { sendReplyEmail: jest.fn().mockResolvedValue(true), sendInvoiceEmail: jest.fn(), sendQuoteEmail: jest.fn() };
  const posts: { url: string; xml: string }[] = [];
  let reply: (xml: string) => string | Error = xml => respond(xml);
  class TestService extends VerifactuService {
    protected storedCert() { return opts.cert === undefined ? CERT : opts.cert; }
    protected async post(url: string, xml: string) { posts.push({ url, xml }); const r = reply(xml); if (r instanceof Error) throw r; return { status: 200, body: r }; }
  }
  const svc = new TestService(fake, { get: () => undefined } as any, mail as any);
  const invoices = new InvoicesService(new SupabaseService(fake), fake, { get: () => undefined } as any, mail as any);
  const issue = async () => { const d = await invoices.create(T, { client_id: 'c1', type: 'invoice', tax_rate: 21, items: [{ description: 'Revisión', quantity: 1, unit_price: 100 }] } as any); await invoices.updateStatus(T, d.id, { status: 'paid' }); return d.id as string; };
  const tenant = () => fake.db.tenants[0];
  return { fake, svc, invoices, issue, tenant, posts, mail, setReply: (f: typeof reply) => { reply = f; }, recs: () => fake.db.verifactu_records as any[] };
}
const at = (iso: string) => new Date(iso);

describe('Envío de registros a la Agencia Tributaria', () => {
  it('envía lo pendiente en el orden de la cadena y guarda la respuesta', async () => {
    const { svc, issue, tenant, posts, recs, fake } = setup();
    await issue(); await issue(); await issue();
    expect(await svc.sendPending(tenant(), at('2026-12-05T10:00:00Z'))).toEqual({ sent: 3 });
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe('https://prewww1.aeat.es/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP');
    expect([...posts[0].xml.matchAll(/<sf:NumSerieFactura>([^<]+)<\/sf:NumSerieFactura><sf:FechaExpedicionFactura>[^<]+<\/sf:FechaExpedicionFactura><\/sf:IDFactura>/g)].map(m => m[1])).toEqual([1, 2, 3].map(n => `FAC-${new Date().getFullYear()}-000${n}`));
    expect(posts[0].xml).toContain('<sfLR:Cabecera><sf:ObligadoEmision><sf:NombreRazon>Talleres Prueba SL</sf:NombreRazon><sf:NIF>B12345674</sf:NIF></sf:ObligadoEmision></sfLR:Cabecera>');
    expect(recs().every(r => r.status === 'accepted' && r.aeat_csv === 'A-CSV123' && r.sent_at)).toBe(true);
    expect(fake.db.verifactu_chain[0].last_send_at).toBe('2026-12-05T10:00:00.000Z');
  });

  it('respeta la espera entre envíos que marca la Agencia Tributaria', async () => {
    const { svc, issue, tenant, posts, setReply } = setup();
    await issue();
    setReply(xml => respond(xml, undefined, 120));
    await svc.sendPending(tenant(), at('2026-12-05T10:00:00Z'));
    await issue();
    expect((await svc.sendPending(tenant(), at('2026-12-05T10:01:30Z'))).sent).toBe(0);   // han pasado 90 s de 120
    expect(posts).toHaveLength(1);
    expect((await svc.sendPending(tenant(), at('2026-12-05T10:02:01Z'))).sent).toBe(1);
  });

  it('si el envío falla entero no se pierde nada: reintenta con espera creciente y avisa al quinto intento', async () => {
    const { svc, issue, tenant, recs, mail, setReply, fake } = setup();
    await issue(); await issue();
    setReply(() => new Error('ECONNRESET'));
    let now = at('2026-12-05T10:00:00Z');
    for (let i = 1; i <= 5; i++) {
      const out = await svc.sendPending(tenant(), now);
      expect(out.sent).toBe(0);
      expect(recs().map(r => [r.status, r.tries])).toEqual([['pending', i], ['pending', i]]);
      // antes de la hora de reintento no se vuelve a llamar
      expect((await svc.sendPending(tenant(), new Date(now.getTime() + 30_000))).reason).toMatch(/reintentar/);
      now = new Date(new Date(recs()[0].next_at).getTime() + 1000);
      fake.db.verifactu_chain[0].last_send_at = null;
    }
    expect(mail.sendReplyEmail).toHaveBeenCalledTimes(1);
    expect(mail.sendReplyEmail.mock.calls[0][0]).toMatchObject({ to: 'dueno@example.com', subject: expect.stringMatching(/no están llegando/) });
    setReply(() => FAULT);
    expect((await svc.sendPending(tenant(), now)).reason).toMatch(/4104/);
    fake.db.verifactu_chain[0].last_send_at = null;
    setReply(xml => respond(xml));
    expect(await svc.sendPending(tenant(), new Date(new Date(recs()[0].next_at).getTime() + 1000))).toEqual({ sent: 2 });
  });

  it('un rechazo no frena a los demás; se corrige el dato y se vuelve a enviar como subsanación', async () => {
    const { svc, issue, tenant, recs, mail, setReply, fake, posts } = setup();
    const a = await issue(); await issue();
    const year = new Date().getFullYear();
    setReply(xml => respond(xml, n => n.endsWith('0001') ? { state: 'Incorrecto', code: '1110', message: 'El NIF no está identificado en el censo de la AEAT.' } : { state: 'Correcto' }));
    expect(await svc.sendPending(tenant(), at('2026-12-05T10:00:00Z'))).toEqual({ sent: 1 });
    expect(recs().map(r => r.status)).toEqual(['rejected', 'accepted']);
    expect(recs()[0].last_error).toBe('1110: El NIF no está identificado en el censo de la AEAT.');
    expect(mail.sendReplyEmail.mock.calls[0][0].subject).toMatch(/rechazado/);
    await expect(svc.resubmit(T, recs()[1].id)).rejects.toThrow(BadRequestException);   // el aceptado no se toca

    fake.db.clients[0].nif_cif = '87654321X';   // se corrige el NIF en la ficha
    const fix = await svc.resubmit(T, recs()[0].id);
    expect(fix).toMatchObject({ seq: 3, kind: 'alta', invoice_number: `FAC-${year}-0001`, invoice_date: recs()[0].invoice_date, total: '121.00' });
    expect(recs()[0].superseded).toBe(true);
    expect(fake.db.invoices.find((i: any) => i.id === a).issue_snapshot.client.nif).toBe('87654321X');
    expect(verifyChain(recs()).ok).toBe(true);

    setReply(xml => respond(xml));
    expect(await svc.sendPending(tenant(), at('2026-12-05T10:05:00Z'))).toEqual({ sent: 1 });
    expect(posts[1].xml).toContain('<sf:Subsanacion>S</sf:Subsanacion><sf:RechazoPrevio>X</sf:RechazoPrevio><sf:TipoFactura>F1</sf:TipoFactura>');
    expect(posts[1].xml).toContain('<sf:NIF>87654321X</sf:NIF>');
    const st = await svc.status(T);
    expect(st).toMatchObject({ records: 3, pending: 0, rejected: 0, chain: { ok: true } });
  });

  it('un registro que ya estaba presentado (respuesta perdida) queda como aceptado', async () => {
    const { svc, issue, tenant, recs, setReply } = setup();
    await issue();
    setReply(xml => respond(xml, () => ({ state: 'Incorrecto', code: '3000', message: 'Registro de facturación duplicado.', duplicate: 'Correcta' })));
    expect(await svc.sendPending(tenant(), at('2026-12-05T10:00:00Z'))).toEqual({ sent: 1 });
    expect(recs()[0].status).toBe('accepted');
  });

  it('una anulación viaja como RegistroAnulacion', async () => {
    const { svc, invoices, issue, tenant, posts, recs } = setup();
    const a = await issue();
    await invoices.updateStatus(T, a, { status: 'cancelled' });
    expect(await svc.sendPending(tenant(), at('2026-12-05T10:00:00Z'))).toEqual({ sent: 2 });
    expect(posts[0].xml).toMatch(/<sf:RegistroAnulacion><sf:IDVersion>1\.0<\/sf:IDVersion><sf:IDFactura><sf:IDEmisorFacturaAnulada>B12345674/);
    expect(recs().map(r => [r.kind, r.status])).toEqual([['alta', 'accepted'], ['anulacion', 'accepted']]);
  });

  it('sin certificado, o caducado, no envía y lo dice', async () => {
    const none = setup({ cert: null }); await none.issue();
    expect(await none.svc.sendPending(none.tenant())).toMatchObject({ sent: 0, reason: 'Falta el certificado.' });
    const old = setup({ cert: { ...CERT, valid_to: '2020-01-01T00:00:00Z' } }); await old.issue();
    expect((await old.svc.sendPending(old.tenant())).reason).toMatch(/caducado/);
    expect(none.posts).toHaveLength(0);
  });

  it('con facturas registradas no se apaga ni se cambia de entorno; el entorno real pide certificado', async () => {
    const { svc, issue, fake } = setup({ cert: null });
    await expect(svc.configure(T, { env: 'prod' })).rejects.toThrow(/certificado/);
    fake.db.tenants[0].nif_cif = 'B00000001';
    await expect(svc.configure(T, { enabled: true })).rejects.toThrow(/NIF válido/);
    fake.db.tenants[0].nif_cif = 'B12345674';
    await issue();
    await expect(svc.configure(T, { enabled: false })).rejects.toThrow(/no se puede apagar/);
    expect((await svc.status(T)).certificate).toBeNull();
  });
});

describe('Mensajes del servicio', () => {
  it('puntos de entrada de pruebas y reales, con certificado normal y de sello', () => {
    expect(endpoint('prod')).toBe('https://www1.agenciatributaria.gob.es/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP');
    expect(endpoint('prod', true)).toContain('www10.agenciatributaria.gob.es');
    expect(endpoint('test', true)).toContain('prewww10.aeat.es');
  });

  it('desglose: exenta, no sujeta e inversión del sujeto pasivo', () => {
    const base = { emitter: { nif: 'B12345674', name: 'A & B <SL>' }, number: 'F1', date: '05-12-2026', kind: 'F1', description: 'x', recipient: { name: 'Société', id: { country: 'FR', type: '02', number: 'FR1' } }, tax_total: '0.00', total: '100.00', chain: { first: true }, system: { producer_name: 'P', producer_id: { country: 'US', type: '04', number: '1' }, name: 'OneWay', id: 'OW', version: '1', installation: 'I', only_verifactu: true }, generated_at: 'g', huella: 'H' };
    const d = (reason: string) => /<sf:DetalleDesglose>(.*)<\/sf:DetalleDesglose>/.exec(altaXml({ ...base, breakdown: [{ rate: 0, base: '100.00', amount: '0.00', reason }] }))![1];
    expect(d('E5')).toBe('<sf:Impuesto>01</sf:Impuesto><sf:ClaveRegimen>01</sf:ClaveRegimen><sf:OperacionExenta>E5</sf:OperacionExenta><sf:BaseImponibleOimporteNoSujeto>100.00</sf:BaseImponibleOimporteNoSujeto>');
    expect(d('N2')).toBe('<sf:Impuesto>01</sf:Impuesto><sf:ClaveRegimen>01</sf:ClaveRegimen><sf:CalificacionOperacion>N2</sf:CalificacionOperacion><sf:BaseImponibleOimporteNoSujeto>100.00</sf:BaseImponibleOimporteNoSujeto>');
    expect(d('S2')).toContain('<sf:CalificacionOperacion>S2</sf:CalificacionOperacion><sf:TipoImpositivo>0</sf:TipoImpositivo><sf:BaseImponibleOimporteNoSujeto>100.00</sf:BaseImponibleOimporteNoSujeto><sf:CuotaRepercutida>0.00</sf:CuotaRepercutida>');
    const xml = altaXml({ ...base, breakdown: [] });
    expect(xml).toContain('<sf:NombreRazonEmisor>A &amp; B &lt;SL&gt;</sf:NombreRazonEmisor>');
    expect(xml).toContain('<sf:IDOtro><sf:IDType>02</sf:IDType><sf:ID>FR1</sf:ID></sf:IDOtro>');   // el NIF-IVA no lleva país
    expect(xml).toContain('<sf:Encadenamiento><sf:PrimerRegistro>S</sf:PrimerRegistro></sf:Encadenamiento>');
    expect(() => requestXml({ name: 'x', nif: 'y' }, [])).toThrow();
  });

  it('lee un error general del servicio y una respuesta que no se entiende', () => {
    expect(parseResponse(FAULT)).toMatchObject({ fault: expect.stringContaining('4104'), lines: [] });
    expect(parseResponse('<html>503</html>').fault).toBeTruthy();
    const ok = parseResponse(respond('<sf:RegistroAlta><sf:NumSerieFactura>A&amp;1<', () => ({ state: 'AceptadoConErrores', code: '2000', message: 'Aviso' }), 90));
    expect(ok).toMatchObject({ fault: null, state: 'ok', csv: 'A-CSV123', waitSeconds: 90, lines: [{ number: 'A&1', operation: 'alta', state: 'accepted_with_errors', code: '2000', message: 'Aviso' }] });
  });
});
