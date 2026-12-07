import { SaasBillingService, SETUP_LABEL } from '../saas-billing.service';
import { plansPage } from '../saas-form';

/** Stripe simulado: guarda lo que se le pide y devuelve lo mínimo. */
function fakeStripe() {
  const prices: Record<string, any> = {
    price_m: { id: 'price_m', unit_amount: 9900, currency: 'eur', active: true, product: 'prod_1', recurring: { interval: 'month' } },
    price_y: { id: 'price_y', unit_amount: 95000, currency: 'eur', active: true, product: 'prod_1', recurring: { interval: 'year' } },
  };
  const calls: any = { sessions: [], pricesCreated: [], pricesUpdated: [], products: [], hooks: [] };
  let n = 0;
  const stripe: any = {
    prices: {
      retrieve: jest.fn(async (id: string) => { if (!prices[id]) throw new Error('No such price'); return { ...prices[id], product: prices[id].product }; }),
      create: jest.fn(async (p: any) => { const id = `price_new${++n}`; prices[id] = { id, active: true, ...p }; calls.pricesCreated.push(prices[id]); return prices[id]; }),
      update: jest.fn(async (id: string, p: any) => { Object.assign(prices[id], p); calls.pricesUpdated.push({ id, ...p }); return prices[id]; }),
    },
    products: { create: jest.fn(async (p: any) => { calls.products.push(p); return { id: 'prod_new', ...p }; }), update: jest.fn(async () => ({})) },
    checkout: { sessions: { create: jest.fn(async (p: any) => { calls.sessions.push(p); return { id: 'cs_1', url: 'https://stripe.test/pagar' }; }) } },
    billingPortal: { sessions: { create: jest.fn(async () => ({ url: 'https://stripe.test/portal' })) } },
    subscriptions: { retrieve: jest.fn(async () => ({ status: 'active', items: { data: [{ current_period_end: 1800000000 }] } })) },
    webhookEndpoints: { list: jest.fn(async () => ({ data: [] })), create: jest.fn(async (p: any) => { calls.hooks.push(p); return { id: 'we_1', secret: 'whsec_prueba' }; }) },
  };
  return { stripe, calls, prices };
}

/** Base de datos simulada: solo lo que toca el cobro. */
function fakeDb(state: { payments: any[]; invoices: any[] }) {
  const table = (name: string) => {
    const q: any = { _f: {} as Record<string, any> };
    const rows = () => (name === 'saas_payments' ? state.payments : []).filter(r => Object.entries(q._f).every(([k, v]) => r[k] === v));
    q.select = () => q; q.eq = (k: string, v: any) => { q._f[k] = v; return q; }; q.limit = () => Promise.resolve({ data: rows(), error: null });
    q.maybeSingle = () => Promise.resolve({ data: rows()[0] ?? null, error: null });
    q.single = () => Promise.resolve({ data: q._row ?? rows()[0] ?? null, error: null });
    q.insert = (row: any) => { const r = { id: `row${state.payments.length + 1}`, ...row }; if (name === 'saas_payments') state.payments.push(r); q._row = r; return q; };
    q.update = (patch: any) => ({ eq: (k: string, v: any) => { if (name === 'saas_payments') state.payments.filter(r => r[k] === v).forEach(r => Object.assign(r, patch)); return Promise.resolve({ error: null }); } });
    return q;
  };
  return { from: jest.fn(table) } as any;
}

const INST: any = { id: '11111111-1111-1111-1111-111111111111', slug: 'c4u', status: 'trial', email: 'ana@ejemplo.es', company: 'Ejemplo SL', name: 'Ana', url: 'https://c4u.ejemplo.test', tenant_id: 't1', client_id: 'cli1', stripe_customer_id: null, stripe_subscription_id: null };

function build(env: Record<string, string> = {}) {
  const keys = ['STRIPE_SECRET_KEY', 'SAAS_STRIPE_PRICE_ID', 'SAAS_STRIPE_PRICE_YEAR_ID', 'SAAS_SETUP_FEE', 'SAAS_SETUP_FEE_YEARLY', 'SAAS_STRIPE_WEBHOOK_SECRET'];
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_test_x', SAAS_STRIPE_PRICE_ID: 'price_m', SAAS_STRIPE_PRICE_YEAR_ID: 'price_y', SAAS_SETUP_FEE: '350', ...env });
  for (const [k, v] of Object.entries(env)) if (v === '') delete process.env[k];
  const state = { payments: [] as any[], invoices: [] as any[] };
  const { stripe, calls, prices } = fakeStripe();
  const saas: any = {
    appUrl: () => 'https://factu.ejemplo.test', log: jest.fn(async () => {}), patch: jest.fn(async () => {}), payLink: () => 'https://factu.ejemplo.test/pagar',
    activate: jest.fn(async () => ({ ...INST, status: 'active' })), isReady: async () => true,
  };
  const invoices: any = { create: jest.fn(async (_t: string, dto: any) => { const inv = { id: `inv${state.invoices.length + 1}`, invoice_number: `F-${state.invoices.length + 1}`, ...dto }; state.invoices.push(inv); return inv; }) };
  const adminConfig: any = { updateEnvVars: jest.fn(async (vars: Record<string, string>) => { Object.assign(process.env, vars); }) };
  const sb = fakeDb(state);
  // La tabla de clientes e invoices no hace falta: el cliente ya existe y la factura se marca pagada.
  const base = sb.from;
  sb.from = jest.fn((name: string) => name === 'clients'
    ? { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'cli1' } }) }) }) }) }
    : name === 'invoices' ? { update: () => ({ eq: async () => ({ error: null }) }) }
    : name === 'saas_instances' ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...INST, stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1' } }) }) }) }
    : base(name));
  const svc = new SaasBillingService(sb, saas, invoices, { sendSaasEmail: jest.fn(async () => {}) } as any, adminConfig);
  (svc as any).client = { key: 'sk_test_x', stripe };
  return { svc, calls, prices, state, adminConfig, stripe, invoices };
}

const paid = (id: string, withSetup: boolean) => ({
  id, number: 'ST-1', currency: 'eur', amount_paid: withSetup ? 44900 : 9900, total_excluding_tax: withSetup ? 44900 : 9900,
  lines: { data: [
    ...(withSetup ? [{ description: `1 × ${SETUP_LABEL} (at €350.00)`, amount: 35000, parent: { type: 'invoice_item_details' }, period: { start: 1, end: 1 } }] : []),
    { description: '1 × OneWay (at €99.00 / month)', amount: 9900, parent: { type: 'subscription_item_details', subscription_item_details: { subscription: 'sub_1' } }, period: { start: 1796000000, end: 1798600000 } },
  ] },
});

describe('cobro de las licencias: cuota mensual, anual y configuración inicial', () => {
  it('pago mensual, primera vez: cuota y configuración inicial en un solo pago', async () => {
    const { svc, calls } = build();
    expect(await svc.payUrl(INST, 'month')).toBe('https://stripe.test/pagar');
    const items = calls.sessions[0].line_items;
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({ price: 'price_m', quantity: 1 });
    expect(items[1].price_data).toMatchObject({ currency: 'eur', unit_amount: 35000, product_data: { name: SETUP_LABEL } });
    expect(items[1].price_data.recurring).toBeUndefined();
  });

  it('la página de pago sale con la marca de OneWay y, si Stripe no la acepta, se cobra igual', async () => {
    const { svc, calls, stripe } = build();
    await svc.payUrl(INST, 'month');
    expect(calls.sessions[0].branding_settings).toMatchObject({ display_name: 'OneWay', background_color: '#ffffff', logo: { type: 'url', url: 'https://factu.ejemplo.test/marca/oneway-logo.png' } });
    stripe.checkout.sessions.create.mockRejectedValueOnce(new Error('parámetro no admitido'));
    expect(await svc.payUrl(INST, 'month')).toBe('https://stripe.test/pagar');
    expect(calls.sessions[1].branding_settings).toBeUndefined();
  });

  it('pago anual: sin configuración inicial, salvo que se active', async () => {
    const a = build();
    await a.svc.payUrl(INST, 'year');
    expect(a.calls.sessions[0].line_items).toEqual([{ price: 'price_y', quantity: 1 }]);
    const b = build({ SAAS_SETUP_FEE_YEARLY: 'on' });
    await b.svc.payUrl(INST, 'year');
    expect(b.calls.sessions[0].line_items).toHaveLength(2);
  });

  it('quien ya pagó alguna vez no vuelve a pagar la configuración inicial', async () => {
    const { svc, calls, state } = build();
    state.payments.push({ id: 'p0', instance_id: INST.id, stripe_invoice_id: 'in_viejo' });
    await svc.payUrl(INST, 'month');
    expect(calls.sessions[0].line_items).toEqual([{ price: 'price_m', quantity: 1 }]);
  });

  it('sin cuota anual ni configuración inicial se comporta como antes', async () => {
    const { svc, calls } = build({ SAAS_STRIPE_PRICE_YEAR_ID: '', SAAS_SETUP_FEE: '' });
    expect(await svc.offer(INST)).toBeNull();
    await svc.payUrl(INST, 'year'); // pide anual pero no existe: mensual
    expect(calls.sessions[0].line_items).toEqual([{ price: 'price_m', quantity: 1 }]);
  });

  it('quien tiene la suscripción en vigor va a su portal de pago, sin elegir', async () => {
    const { svc, calls } = build();
    const paying = { ...INST, status: 'active', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1' };
    expect(await svc.offer(paying)).toBeNull();
    expect(await svc.payUrl(paying, 'year')).toBe('https://stripe.test/portal');
    expect(calls.sessions).toHaveLength(0);
  });

  it('la oferta lleva los dos precios y la configuración que toca en cada uno', async () => {
    const { svc } = build();
    expect(await svc.offer(INST)).toEqual({ currency: 'EUR', month: 99, year: 950, setup_month: 350, setup_year: 0 });
  });

  it('la factura lleva una línea por la cuota y otra por la configuración inicial, y no se duplica', async () => {
    const { svc, state } = build();
    await (svc as any).onInvoicePaid(paid('in_1', true));
    expect(state.invoices).toHaveLength(1);
    const items = state.invoices[0].items;
    expect(items.map((i: any) => i.unit_price)).toEqual([350, 99]);
    expect(items[0].description).toBe(SETUP_LABEL);
    expect(items[1].description).toMatch(/^Licencia del programa \(c4u\)/);
    await (svc as any).onInvoicePaid(paid('in_1', true)); // Stripe repite el aviso
    expect(state.invoices).toHaveLength(1);
    await (svc as any).onInvoicePaid(paid('in_2', false)); // renovación: una sola línea
    expect(state.invoices[1].items).toHaveLength(1);
    expect(state.invoices[1].items[0].unit_price).toBe(99);
  });

  it('cambiar precios: no crea nada si el importe es el mismo; si cambia, crea el nuevo y retira el anterior', async () => {
    const { svc, calls, adminConfig } = build();
    await svc.setPrices({ amount: '99', year: '950,00' }, 'prueba');
    expect(calls.pricesCreated).toHaveLength(0);
    const p = await svc.setPrices({ amount: '109', setup: '0', setup_yearly: true }, 'prueba');
    expect(calls.pricesCreated).toHaveLength(1);
    expect(calls.pricesCreated[0]).toMatchObject({ unit_amount: 10900, recurring: { interval: 'month' }, product: 'prod_1' });
    expect(calls.pricesUpdated).toContainEqual({ id: 'price_m', active: false });
    expect(adminConfig.updateEnvVars).toHaveBeenCalledWith({ SAAS_SETUP_FEE: '0', SAAS_SETUP_FEE_YEARLY: 'on' });
    expect(p).toMatchObject({ amount: 109, year: 950, setup: 0, setup_yearly: true });
    await expect(svc.setPrices({ amount: '-5' }, 'prueba')).rejects.toThrow(/Cuota mensual/);
  });

  it('preparar Stripe crea producto, dos cuotas y el aviso de pagos; solo lo que falta', async () => {
    const { svc, calls, stripe } = build({ SAAS_STRIPE_PRICE_ID: '', SAAS_STRIPE_PRICE_YEAR_ID: '', SAAS_SETUP_FEE: '' });
    const p = await svc.setupStripe({ amount: '99', year: '950', setup: '350' }, 'prueba');
    expect(calls.products[0].name).toBe('OneWay');
    expect(calls.pricesCreated.map((x: any) => [x.unit_amount, x.recurring.interval])).toEqual([[9900, 'month'], [95000, 'year']]);
    expect(calls.hooks[0]).toMatchObject({ url: 'https://factu.ejemplo.test/webhooks/stripe-saas' });
    expect(calls.hooks[0].enabled_events).toEqual(expect.arrayContaining(['invoice.paid', 'invoice.payment_failed', 'checkout.session.completed', 'customer.subscription.deleted']));
    expect(p).toMatchObject({ configured: true, amount: 99, year: 950, setup: 350, webhook: true });
    await svc.setupStripe({}, 'prueba'); // segunda vez: no repite nada
    expect(stripe.products.create).toHaveBeenCalledTimes(1);
    expect(stripe.webhookEndpoints.create).toHaveBeenCalledTimes(1);
  });

  it('si en Stripe ya hay un aviso hacia aquí sin su clave, no crea otro', async () => {
    const { svc, stripe } = build();
    stripe.webhookEndpoints.list.mockResolvedValueOnce({ data: [{ url: 'https://factu.ejemplo.test/webhooks/stripe-saas' }] });
    await expect(svc.setupStripe({}, 'prueba')).rejects.toThrow(/ya hay un aviso/);
    expect(stripe.webhookEndpoints.create).not.toHaveBeenCalled();
  });
});

describe('página para elegir cómo pagar', () => {
  const html = plansPage({ color: '#0ea5e9', company: 'Ejemplo <SL>', monthHref: 'https://x.test/c?t=a&p=month', yearHref: 'https://x.test/c?t=a&p=year', offer: { currency: 'EUR', month: 99, year: 950, setup_month: 350, setup_year: 0 } });
  it('enseña los dos precios, el ahorro y lo que se paga hoy', () => {
    expect(html).toContain('950 €'); expect(html).toContain('99 €');
    expect(html).toContain('Ahorras 20 %');
    expect(html).toContain('Hoy pagas <strong>449 €</strong>'); // mensual: 99 + 350
    expect(html).toContain('Configuración inicial incluida');
    expect(html).toContain('p=year'); expect(html).toContain('p=month');
  });
  it('no deja pasar HTML del nombre de la empresa ni nombra otros productos', () => {
    expect(html).toContain('Ejemplo &lt;SL&gt;');
    expect(html).not.toMatch(/factuIGN|Wayp/i);
  });
});

describe('cobro de Wayp', () => {
  afterEach(() => { for (const k of ['SAAS_WAYP_STRIPE_PRICE_ID', 'SAAS_WAYP_STRIPE_PRICE_YEAR_ID', 'SAAS_WAYP_SETUP_FEE']) delete process.env[k]; });

  it('cobra con los precios de Wayp, no con los de OneWay', async () => {
    const { svc, calls, prices } = build({ SAAS_WAYP_STRIPE_PRICE_ID: 'price_wm', SAAS_WAYP_SETUP_FEE: '190' });
    prices.price_wm = { id: 'price_wm', unit_amount: 7900, currency: 'eur', active: true, product: 'prod_w', recurring: { interval: 'month' } };
    await svc.payUrl({ ...INST, product: 'wayp' });
    const s = calls.sessions[calls.sessions.length - 1];
    expect(s.line_items[0]).toEqual({ price: 'price_wm', quantity: 1 });
    expect(s.line_items[1].price_data).toMatchObject({ unit_amount: 19000, product_data: { name: SETUP_LABEL } });
    expect(s.metadata).toMatchObject({ saas_product: 'wayp' });
    expect(await svc.price('wayp')).toMatchObject({ configured: true, amount: 79, setup: 190, year: null });
    expect(await svc.price('oneway')).toMatchObject({ amount: 99, setup: 350 });
  });

  it('sin precios de Wayp no hay pago en línea para Wayp aunque OneWay los tenga', async () => {
    const { svc } = build();
    await expect(svc.payUrl({ ...INST, product: 'wayp' })).rejects.toThrow(/no está disponible/);
    expect(await svc.price('wayp')).toMatchObject({ configured: false, can_setup: true });
  });

  it('«Preparar Stripe» crea el producto Wayp y guarda sus variables', async () => {
    const { svc, calls, adminConfig } = build({ SAAS_STRIPE_WEBHOOK_SECRET: 'whsec_ya' });
    await svc.setupStripe({ amount: '79', year: '780', setup: '190' }, 'prueba', 'wayp');
    expect(calls.products[0]).toMatchObject({ name: 'Wayp' });
    const saved = Object.assign({}, ...adminConfig.updateEnvVars.mock.calls.map((c: any[]) => c[0]));
    expect(Object.keys(saved).sort()).toEqual(['SAAS_WAYP_SETUP_FEE', 'SAAS_WAYP_STRIPE_PRICE_ID', 'SAAS_WAYP_STRIPE_PRICE_YEAR_ID']);
    expect(process.env.SAAS_STRIPE_PRICE_ID).toBe('price_m');
    expect(calls.hooks).toHaveLength(0);
  });
});
