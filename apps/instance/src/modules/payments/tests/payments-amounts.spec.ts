import { PaymentsService, coversTotal, mentions } from '../payments.service';

/** Base de datos mínima: una factura y un registro de lo que se le cambia. */
function makeDb(invoice: any) {
  const updates: any[] = [];
  const db: any = {
    updates,
    from(table: string) {
      const q: any = {
        _update: null as any,
        select: () => q,
        eq: () => q,
        upsert: async () => ({ error: null }),
        insert: async () => ({ error: null }),
        update(v: any) { q._update = v; return q; },
        maybeSingle: async () => ({ data: table === 'invoices' ? invoice : null, error: null }),
        single: async () => ({ data: table === 'invoices' ? invoice : null, error: null }),
        then(res: any) { if (q._update && table === 'invoices') updates.push(q._update); return Promise.resolve({ data: null, error: null }).then(res); },
      };
      return q;
    },
  };
  return db;
}

function makeService(invoice: any, stripe?: any) {
  const db = makeDb(invoice);
  const supabase: any = { client: db, findOne: async () => invoice };
  // En esta rama el estado lo aplica InvoicesService (por Veri*Factu): aquí se anota como un cambio más.
  const invoices: any = { applyPaymentStatus: async (_t: string, _id: string, status: string) => { db.updates.push({ status }); return null; } };
  const svc = new PaymentsService({ get: () => 'sk_test_fake' } as any, supabase, db, invoices);
  if (stripe) (svc as any).stripe = stripe;
  return { svc, db };
}

const ev = (type: string, object: any) => ({ id: 'evt_1', type, data: { object } }) as any;

describe('coversTotal / mentions', () => {
  it('compara céntimos cobrados con el total', () => {
    expect(coversTotal(12100, 121)).toBe(true);
    expect(coversTotal(12099, 121)).toBe(true); // un céntimo de redondeo
    expect(coversTotal(100, 121)).toBe(false);
    expect(coversTotal(null, 121)).toBe(false);
  });
  it('el número de factura tiene que ser exacto', () => {
    expect(mentions('Factura F-12', 'F-12')).toBe(true);
    expect(mentions('Factura F-123', 'F-12')).toBe(false);
    expect(mentions('Pago 2026/001.', '2026/001')).toBe(true);
  });
});

describe('Avisos de Stripe: no se da por pagada una factura con un cobro que no la cubre', () => {
  const invoice = { id: 'inv-1', total: 1210, invoice_number: 'F-1', status: 'sent', currency: 'EUR' };

  it('enlace de pago por menos del total: no se marca', async () => {
    const { svc, db } = makeService(invoice);
    await svc.handleStripeEvent('t1', ev('checkout.session.completed', { metadata: { invoice_id: 'inv-1' }, amount_total: 100, currency: 'eur', payment_status: 'paid' }));
    expect(db.updates).toHaveLength(0);
  });

  it('enlace de pago por el total: pagada', async () => {
    const { svc, db } = makeService(invoice);
    await svc.handleStripeEvent('t1', ev('checkout.session.completed', { metadata: { invoice_id: 'inv-1' }, amount_total: 121000, currency: 'eur', payment_status: 'paid' }));
    expect(db.updates[0].status).toBe('paid');
  });

  it('enlace de pago sin cobrar todavía: no se marca', async () => {
    const { svc, db } = makeService(invoice);
    await svc.handleStripeEvent('t1', ev('checkout.session.completed', { metadata: { invoice_id: 'inv-1' }, amount_total: 121000, currency: 'eur', payment_status: 'unpaid' }));
    expect(db.updates).toHaveLength(0);
  });

  it('pago directo por menos del total: no se marca', async () => {
    const { svc, db } = makeService(invoice);
    await svc.handleStripeEvent('t1', ev('payment_intent.succeeded', { id: 'pi_1', amount: 5000, currency: 'eur', metadata: { invoice_id: 'inv-1' } }));
    expect(db.updates).toHaveLength(0);
  });

  it('primer plazo (50 %): cobrada en parte; segundo plazo: pagada', async () => {
    const a = makeService(invoice);
    await a.svc.handleStripeEvent('t1', ev('payment_intent.succeeded', { id: 'pi_1', amount: 60500, currency: 'eur', metadata: { invoice_id: 'inv-1', payment_phase: 'deposit' } }));
    expect(a.db.updates[0].status).toBe('partially_paid');
    const b = makeService(invoice);
    await b.svc.handleStripeEvent('t1', ev('payment_intent.succeeded', { id: 'pi_2', amount: 60500, currency: 'eur', metadata: { invoice_id: 'inv-1', payment_phase: 'final' } }));
    expect(b.db.updates[0].status).toBe('paid');
  });

  it('un pago fallido o devuelto sigue cambiando el estado', async () => {
    const { svc, db } = makeService(invoice);
    await svc.handleStripeEvent('t1', ev('payment_intent.payment_failed', { id: 'pi_1', amount: 121000, currency: 'eur', metadata: { invoice_id: 'inv-1' } }));
    expect(db.updates[0].status).toBe('overdue');
  });
});

describe('Comprobar el pago a mano', () => {
  const base = { id: 'inv-1', total: 1210, invoice_number: 'F-1', status: 'sent', currency: 'EUR', stripe_payment_intent_id: null, payment_link: 'https://buy.stripe.com/test_x' };
  const session = (o: any) => ({ id: 'cs_1', status: 'complete', payment_status: 'paid', currency: 'eur', amount_total: 121000, metadata: {}, payment_intent: 'pi_9', created: 1, ...o });
  const stripe = (sessions: any[], intents: any[] = []) => ({
    checkout: { sessions: { list: async () => ({ data: sessions }) } },
    paymentIntents: { list: () => ({ async *[Symbol.asyncIterator]() { yield* intents; } }), retrieve: async (id: string) => intents.find(i => i.id === id), search: async () => ({ data: intents }) },
  });

  it('un cobro del mismo importe que no es de esta factura no la paga', async () => {
    const { svc } = makeService(base, stripe([session({ metadata: { invoice_id: 'otra' } }), session({})]));
    const marked = jest.spyOn(svc as any, '_markInvoicePaid').mockResolvedValue(undefined);
    const r: any = await svc.verifyPayment('t1', 'inv-1');
    expect(marked).not.toHaveBeenCalled();
    expect(r.synced).toBe(false);
    expect(r.message).toMatch(/mismo importe/);
  });

  it('el cobro de esta factura por su total sí', async () => {
    const { svc } = makeService(base, stripe([session({ metadata: { invoice_id: 'inv-1' } })]));
    const marked = jest.spyOn(svc as any, '_markInvoicePaid').mockResolvedValue(undefined);
    await svc.verifyPayment('t1', 'inv-1');
    expect(marked).toHaveBeenCalledTimes(1);
  });

  it('el cobro de esta factura por menos del total no', async () => {
    const { svc } = makeService(base, stripe([session({ metadata: { invoice_id: 'inv-1' }, amount_total: 50000 })]));
    const marked = jest.spyOn(svc as any, '_markInvoicePaid').mockResolvedValue(undefined);
    const r: any = await svc.verifyPayment('t1', 'inv-1');
    expect(marked).not.toHaveBeenCalled();
    expect(r.message).toMatch(/no cubre/);
  });

  it('con solo el primer plazo cobrado queda cobrada en parte, no pagada', async () => {
    const pi = { id: 'pi_dep', status: 'succeeded', amount: 60500, currency: 'eur', created: 1, metadata: { invoice_id: 'inv-1', payment_phase: 'deposit' } };
    const { svc, db } = makeService({ ...base, stripe_payment_intent_id: 'pi_dep' }, stripe([], [pi]));
    const marked = jest.spyOn(svc as any, '_markInvoicePaid').mockResolvedValue(undefined);
    const r: any = await svc.verifyPayment('t1', 'inv-1');
    expect(marked).not.toHaveBeenCalled();
    expect(r.invoice_status).toBe('partially_paid');
    expect(db.updates[0].status).toBe('partially_paid');
  });
});
