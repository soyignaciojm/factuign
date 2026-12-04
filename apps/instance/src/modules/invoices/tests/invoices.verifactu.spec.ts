import { BadRequestException } from '@nestjs/common';
import { InvoicesService } from '../invoices.service';
import { SupabaseService } from '../../../common/supabase.service';
import { fakeSupabase } from '../../whatsapp/tests/fake-supabase';
import { verifyChain, qrOf } from '../../verifactu/registro';

/**
 * Emisión de facturas con Veri*factu activo, sobre una base de datos en memoria que imita las dos
 * funciones de PostgreSQL que usa (numeración y añadir a la cadena). El SQL real se prueba aparte.
 */
const T = 'aaaaaaaa-0000-4000-8000-000000000001';
const NIF_EMISOR = 'B12345674';   // NIF de sociedad con dígito de control correcto
const NIF_CLIENTE = '12345678Z';

function setup(opts: { enabled?: boolean; tenant?: Record<string, any>; client?: Record<string, any> } = {}) {
  const fake = fakeSupabase({
    tenants: [{ id: T, name: 'Talleres Prueba SL', nif_cif: NIF_EMISOR, country: 'ES', invoice_prefix: 'FAC', credit_note_prefix: 'R', verifactu: { enabled: opts.enabled !== false, env: 'test' }, ...opts.tenant }],
    clients: [{ id: 'c1', tenant_id: T, name: 'Ana Cliente', email: 'ana@example.com', nif_cif: NIF_CLIENTE, country: 'ES', ...opts.client }],
    invoices: [], verifactu_records: [], invoice_sequences: [],
  });
  let failAppend = 0, moved = 0;
  fake.rpc = async (fn: string, a: any) => {
    if (fn === 'next_invoice_number') {
      let row = fake.db.invoice_sequences.find((r: any) => r.type === a.p_type && r.year === a.p_year);
      if (!row) fake.db.invoice_sequences.push(row = { type: a.p_type, year: a.p_year, last_number: 0 });
      return { data: ++row.last_number, error: null };
    }
    if (fn === 'verifactu_append') {
      if (failAppend > 0) { failAppend--; return { data: null, error: { message: 'connection lost' } }; }
      if (moved > 0) { moved--; return { data: null, error: { message: 'CHAIN_MOVED' } }; }
      const recs = fake.db.verifactu_records;
      if (recs.length !== a.p_expected_seq) return { data: null, error: { message: 'CHAIN_MOVED' } };
      const inv = fake.db.invoices.find((r: any) => r.id === a.p_record.invoice_id);
      if (recs.some((r: any) => r.invoice_id === inv.id && r.kind === a.p_record.kind)) return { data: null, error: { message: 'ALREADY_REGISTERED' } };
      const rec = { ...a.p_record, prev_huella: a.p_record.prev_huella || null, tenant_id: T, seq: recs.length + 1, status: 'pending' };
      recs.push(rec);
      if (rec.kind === 'alta') Object.assign(inv, a.p_invoice, { sent_at: inv.sent_at ?? a.p_invoice.issued_at });
      else Object.assign(inv, { status: 'cancelled', annulled_at: new Date().toISOString() });
      return { data: rec, error: null };
    }
    return { data: null, error: { message: `rpc ${fn}` } };
  };
  const notifications = { sendInvoiceEmail: jest.fn().mockResolvedValue(true), sendQuoteEmail: jest.fn().mockResolvedValue(true) };
  const svc = new InvoicesService(new SupabaseService(fake), fake, { get: () => undefined } as any, notifications as any);
  const draft = (extra: Record<string, any> = {}) => svc.create(T, { client_id: 'c1', type: 'invoice', tax_rate: 21, items: [{ description: 'Revisión', quantity: 1, unit_price: 100 }], ...extra } as any);
  return { fake, svc, draft, notifications, failNext: (n = 1) => { failAppend = n; }, moveNext: (n = 1) => { moved = n; } };
}
const inv = (fake: any, id: string) => fake.db.invoices.find((r: any) => r.id === id);

describe('Facturas con Veri*factu', () => {
  it('el borrador no tiene número de la serie; se le da al emitir, con su registro encadenado', async () => {
    const { fake, svc, draft } = setup();
    const a = await draft(); const b = await draft();
    expect(a.invoice_number).toMatch(/^BORRADOR-/);
    expect(fake.db.invoice_sequences).toHaveLength(0);

    await svc.updateStatus(T, b.id, { status: 'sent' });     // se emite primero la segunda
    await svc.updateStatus(T, a.id, { status: 'sent' });
    const year = new Date().getFullYear();
    expect(inv(fake, b.id).invoice_number).toBe(`FAC-${year}-0001`);
    expect(inv(fake, a.id).invoice_number).toBe(`FAC-${year}-0002`);
    expect(inv(fake, a.id)).toMatchObject({ status: 'sent', invoice_kind: 'F1', subtotal: 100, tax_amount: 21, total: 121 });
    expect(inv(fake, a.id).issued_at).toBeTruthy();
    expect(inv(fake, a.id).issue_snapshot.client).toMatchObject({ name: 'Ana Cliente', nif: NIF_CLIENTE });

    const recs = fake.db.verifactu_records;
    expect(recs).toHaveLength(2);
    expect(recs[0].prev_huella).toBeNull();
    expect(recs[1].prev_huella).toBe(recs[0].huella);
    expect(recs[1].payload.chain).toMatchObject({ first: false, invoice_number: `FAC-${year}-0001`, huella: recs[0].huella });
    expect(recs[0].payload.system).toMatchObject({ name: 'OneWay', producer_name: 'Dream Big 14 LLC' });
    expect(recs[0].payload.breakdown).toEqual([{ tax: '01', regime: '01', rate: 21, base: '100.00', amount: '21.00', reason: null }]);
    expect(verifyChain(recs)).toMatchObject({ ok: true, count: 2 });
    expect(qrOf('test', recs[0])).toBe(`https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=${NIF_EMISOR}&numserie=FAC-${year}-0001&fecha=${recs[0].invoice_date}&importe=121.00`);
  });

  it('borrar un borrador no gasta número: la serie no tiene huecos', async () => {
    const { fake, svc, draft } = setup();
    const a = await draft(); const b = await draft();
    await svc.remove(T, a.id);
    await svc.updateStatus(T, b.id, { status: 'sent' });
    expect(inv(fake, b.id).invoice_number).toMatch(/-0001$/);
  });

  it('no emite si faltan datos fiscales, y no gasta número', async () => {
    const { fake, svc, draft } = setup({ client: { nif_cif: '12345678A' } });
    const a = await draft();
    await expect(svc.updateStatus(T, a.id, { status: 'sent' })).rejects.toThrow(/NIF del cliente/);
    expect(inv(fake, a.id).status).toBe('draft');
    expect(fake.db.invoice_sequences).toHaveLength(0);
    expect(fake.db.verifactu_records).toHaveLength(0);
  });

  it('pide el motivo de las líneas sin IVA y el NIF de la empresa', async () => {
    const { svc, draft } = setup({ tenant: { nif_cif: '' } });
    const a = await draft({ tax_rate: 0 });
    await expect(svc.updateStatus(T, a.id, { status: 'sent' })).rejects.toThrow(/NIF de tu empresa.*líneas sin IVA/s);
  });

  it('una factura simplificada no necesita el NIF del cliente', async () => {
    const { fake, svc, draft } = setup({ client: { nif_cif: null } });
    const a = await draft({ invoice_kind: 'F2' });
    await svc.updateStatus(T, a.id, { status: 'sent' });
    expect(fake.db.verifactu_records[0]).toMatchObject({ invoice_kind: 'F2' });
    expect(fake.db.verifactu_records[0].payload.recipient).toBeNull();
  });

  it('cliente extranjero: se identifica con su tipo de documento', async () => {
    const { fake, svc, draft } = setup({ client: { country: 'FR', nif_cif: 'FR12345678901', id_type: '02' } });
    const a = await draft({ tax_rate: 0, zero_tax_reason: 'E5' });
    await svc.updateStatus(T, a.id, { status: 'sent' });
    const p = fake.db.verifactu_records[0].payload;
    expect(p.recipient).toEqual({ name: 'Ana Cliente', id: { country: 'FR', type: '02', number: 'FR12345678901' } });
    expect(p.breakdown[0]).toMatchObject({ rate: 0, base: '100.00', amount: '0.00', reason: 'E5' });
  });

  it('IVA de cada línea y descuento sobre la base', async () => {
    const { fake, svc, draft } = setup();
    const a = await draft({ discount_amount: 30, items: [{ description: 'Pieza', quantity: 2, unit_price: 100, tax_rate: 21 }, { description: 'Libro', quantity: 1, unit_price: 100, tax_rate: 4 }] });
    expect(a).toMatchObject({ subtotal: 300, tax_amount: 41.4, total: 311.4 });
    await svc.updateStatus(T, a.id, { status: 'sent' });
    expect(fake.db.verifactu_records[0].payload.breakdown.map((l: any) => [l.rate, l.base, l.amount])).toEqual([[21, '180.00', '37.80'], [4, '90.00', '3.60']]);
    expect(fake.db.verifactu_records[0]).toMatchObject({ tax_total: '41.40', total: '311.40' });
  });

  it('emitida: no se borra, no vuelve a borrador y no se edita', async () => {
    const { svc, draft } = setup();
    const a = await draft();
    await svc.updateStatus(T, a.id, { status: 'sent' });
    await expect(svc.remove(T, a.id)).rejects.toThrow(BadRequestException);
    await expect(svc.updateStatus(T, a.id, { status: 'draft' })).rejects.toThrow(/no vuelve a borrador/);
    await expect(svc.update(T, a.id, { notes: 'x' } as any)).rejects.toThrow(BadRequestException);
  });

  it('si el registro falla, la factura conserva su número y se reintenta sin hueco', async () => {
    const { fake, svc, draft, failNext } = setup();
    const a = await draft();
    failNext();
    await expect(svc.updateStatus(T, a.id, { status: 'sent' })).rejects.toThrow(/conserva su número/);
    expect(inv(fake, a.id)).toMatchObject({ status: 'draft', invoice_number: expect.stringMatching(/-0001$/) });
    await expect(svc.remove(T, a.id)).rejects.toThrow(BadRequestException);   // ya tiene número: no se borra
    await svc.updateStatus(T, a.id, { status: 'sent' });
    expect(inv(fake, a.id).invoice_number).toMatch(/-0001$/);
    expect(fake.db.invoice_sequences[0].last_number).toBe(1);
    expect(fake.db.verifactu_records).toHaveLength(1);
  });

  it('si la cadena avanza mientras tanto, recalcula la huella y lo consigue', async () => {
    const { fake, svc, draft, moveNext } = setup();
    const a = await draft();
    moveNext(2);
    await svc.updateStatus(T, a.id, { status: 'sent' });
    expect(verifyChain(fake.db.verifactu_records)).toMatchObject({ ok: true, count: 1 });
  });

  it('rectificativa: serie propia, enlazada a la original, que queda rectificada al emitirla', async () => {
    const { fake, svc, draft } = setup();
    const a = await draft();
    await expect(svc.createCreditNote(T, a.id)).rejects.toThrow(BadRequestException);   // un borrador no se rectifica
    await svc.updateStatus(T, a.id, { status: 'sent' });
    const r = await svc.createCreditNote(T, a.id) as any;
    expect(r).toMatchObject({ invoice_kind: 'R1', rectification_type: 'I', subtotal: -100, tax_amount: -21, total: -121, converted_from_id: a.id });
    expect(r.invoice_number).toMatch(/^BORRADOR-/);
    expect(inv(fake, a.id).status).toBe('sent');
    await expect(svc.createCreditNote(T, a.id)).rejects.toThrow(/ya tiene una rectificativa/);

    await svc.updateStatus(T, r.id, { status: 'sent' });
    const year = new Date().getFullYear();
    expect(inv(fake, r.id).invoice_number).toBe(`R-${year}-0001`);
    expect(inv(fake, a.id).status).toBe('refunded');
    const rec = fake.db.verifactu_records[1];
    expect(rec).toMatchObject({ invoice_kind: 'R1', total: '-121.00', tax_total: '-21.00' });
    expect(rec.payload.rectification).toMatchObject({ type: 'I', invoices: [{ emitter_nif: NIF_EMISOR, number: `FAC-${year}-0001`, date: fake.db.verifactu_records[0].invoice_date }] });
    expect(verifyChain(fake.db.verifactu_records).ok).toBe(true);
  });

  it('anular una emitida añade su registro de anulación; un borrador se cancela sin registro', async () => {
    const { fake, svc, draft } = setup();
    const a = await draft(); const b = await draft();
    await svc.updateStatus(T, b.id, { status: 'cancelled' });
    expect(fake.db.verifactu_records).toHaveLength(0);
    await svc.updateStatus(T, a.id, { status: 'sent' });
    await svc.updateStatus(T, a.id, { status: 'cancelled' });
    expect(inv(fake, a.id)).toMatchObject({ status: 'cancelled' });
    expect(fake.db.verifactu_records.map((r: any) => r.kind)).toEqual(['alta', 'anulacion']);
    expect(verifyChain(fake.db.verifactu_records).ok).toBe(true);
    await expect(svc.updateStatus(T, a.id, { status: 'paid' })).rejects.toThrow(/anulada/);
  });

  it('detecta un registro alterado', async () => {
    const { fake, svc, draft } = setup();
    for (let i = 0; i < 3; i++) await svc.updateStatus(T, (await draft()).id, { status: 'sent' });
    const tampered = fake.db.verifactu_records.map((r: any) => ({ ...r }));
    tampered[1].total = '1.00';
    expect(verifyChain(tampered)).toMatchObject({ ok: false, broken_at: 2 });
    expect(verifyChain([tampered[0], tampered[2]])).toMatchObject({ ok: false, broken_at: 3 });
  });

  it('cobro de Stripe: emite el borrador; sin datos fiscales apunta el cobro y avisa; una devolución no cambia la factura', async () => {
    const { fake, svc, draft } = setup();
    const a = await draft();
    expect(await svc.applyPaymentStatus(T, a.id, 'paid')).toBe('paid');
    expect(inv(fake, a.id)).toMatchObject({ status: 'paid', invoice_number: expect.stringMatching(/-0001$/) });
    expect(inv(fake, a.id).paid_at).toBeTruthy();
    expect(await svc.applyPaymentStatus(T, a.id, 'refunded')).toBeNull();
    expect(inv(fake, a.id).status).toBe('paid');

    const bad = setup({ client: { nif_cif: null } });
    const b = await bad.draft();
    expect(await bad.svc.applyPaymentStatus(T, b.id, 'paid')).toBeNull();
    expect(inv(bad.fake, b.id)).toMatchObject({ status: 'draft' });
    expect(inv(bad.fake, b.id).paid_at).toBeTruthy();
  });

  it('enviar por WhatsApp emite la factura', async () => {
    const { fake, svc, draft } = setup();
    const a = await draft();
    const issued = await svc.ensureIssued(T, a.id);
    expect(issued).toMatchObject({ status: 'sent', invoice_number: expect.stringMatching(/-0001$/) });
    await svc.markSent(T, a.id, { ycloud_status: 'sent' });
    expect(inv(fake, a.id)).toMatchObject({ status: 'sent', ycloud_status: 'sent' });
    expect(fake.db.verifactu_records).toHaveLength(1);
  });
});

describe('Facturas sin Veri*factu (como siempre)', () => {
  it('número al crear, sin registros, y las reglas de siempre', async () => {
    const { fake, svc, draft } = setup({ enabled: false, client: { nif_cif: null } });
    const a = await draft();
    expect(a.invoice_number).toMatch(/^FAC-\d{4}-0001$/);
    expect(a).toMatchObject({ subtotal: 100, tax_amount: 21, total: 121 });
    await svc.updateStatus(T, a.id, { status: 'sent' });
    expect(inv(fake, a.id)).toMatchObject({ status: 'sent' });
    expect(inv(fake, a.id).issued_at).toBeUndefined();
    expect(fake.db.verifactu_records).toHaveLength(0);
    expect(await svc.applyPaymentStatus(T, a.id, 'paid')).toBe('paid');
    const r = await svc.createCreditNote(T, a.id) as any;
    expect(r.invoice_number).toMatch(/^R-\d{4}-0001$/);
    expect(inv(fake, a.id).status).toBe('refunded');
    await expect(svc.remove(T, a.id)).rejects.toThrow(BadRequestException);
    await expect(svc.updateStatus(T, a.id, { status: 'draft' })).rejects.toThrow(BadRequestException);
  });
});
