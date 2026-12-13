import { SaasBillingService, EXTRA_TAG } from '../saas-billing.service';
import { SaasLicensesService } from '../saas-licenses.service';
import { planOf, planName, envName, defaultUsers, extraUsers } from '../saas.products';
import { generateKeyPairSync } from 'crypto';

const KEYS = ['STRIPE_SECRET_KEY', 'SAAS_WAYP_STRIPE_PRICE_ID', 'SAAS_WAYP_STRIPE_PRICE_YEAR_ID', 'SAAS_WAYP_EXTRA_PRICE_ID', 'SAAS_WAYP_EXTRA_PRICE_YEAR_ID', 'SAAS_WAYP_DEFAULT_USERS',
  'SAAS_WAYP_PEDIDOS_STRIPE_PRICE_ID', 'SAAS_WAYP_PEDIDOS_STRIPE_PRICE_YEAR_ID', 'SAAS_WAYP_PEDIDOS_SETUP_FEE', 'SAAS_WAYP_PEDIDOS_SETUP_FEE_YEARLY', 'SAAS_WAYP_PEDIDOS_DEFAULT_USERS',
  'SAAS_WAYP_PEDIDOS_EXTRA_PRICE_ID', 'SAAS_WAYP_PEDIDOS_EXTRA_PRICE_YEAR_ID', 'SAAS_WAYP_SETUP_FEE', 'SAAS_STRIPE_WEBHOOK_SECRET'];

const INST: any = { id: '22222222-2222-2222-2222-222222222222', slug: 'varilleros', status: 'trial', email: 'ana@ejemplo.es', company: 'Varilleros', name: 'Ana', url: 'https://varilleros.wayp.test',
  tenant_id: 't1', client_id: 'cli1', stripe_customer_id: null, stripe_subscription_id: null, product: 'wayp', plan: 'pedidos', max_users: 4 };

function build(env: Record<string, string> = {}, sub: any = null) {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_test_x', SAAS_WAYP_STRIPE_PRICE_ID: 'base_m', SAAS_WAYP_PEDIDOS_STRIPE_PRICE_ID: 'ped_m', SAAS_WAYP_PEDIDOS_STRIPE_PRICE_YEAR_ID: 'ped_y',
    SAAS_WAYP_PEDIDOS_EXTRA_PRICE_ID: 'seat_m', SAAS_WAYP_PEDIDOS_EXTRA_PRICE_YEAR_ID: 'seat_y', SAAS_STRIPE_WEBHOOK_SECRET: 'whsec_x', ...env });
  const prices: Record<string, any> = {
    base_m: { id: 'base_m', unit_amount: 7900, currency: 'eur', active: true, product: 'prod_base', recurring: { interval: 'month' } },
    ped_m: { id: 'ped_m', unit_amount: 14900, currency: 'eur', active: true, product: 'prod_ped', recurring: { interval: 'month' } },
    ped_y: { id: 'ped_y', unit_amount: 149000, currency: 'eur', active: true, product: 'prod_ped', recurring: { interval: 'year' } },
    seat_m: { id: 'seat_m', unit_amount: 1500, currency: 'eur', active: true, product: 'prod_seat', recurring: { interval: 'month' }, metadata: { saas: EXTRA_TAG } },
    seat_y: { id: 'seat_y', unit_amount: 18000, currency: 'eur', active: true, product: 'prod_seat', recurring: { interval: 'year' }, metadata: { saas: EXTRA_TAG } },
  };
  const calls: any = { sessions: [], subUpdates: [], products: [], pricesCreated: [] };
  let n = 0;
  const stripe: any = {
    prices: {
      retrieve: jest.fn(async (id: string) => { if (!prices[id]) throw new Error('No such price'); return prices[id]; }),
      create: jest.fn(async (p: any) => { const id = `new${++n}`; prices[id] = { id, active: true, ...p }; calls.pricesCreated.push(prices[id]); return prices[id]; }),
      update: jest.fn(async () => ({})),
    },
    products: { create: jest.fn(async (p: any) => { calls.products.push(p); return { id: `prod_new${calls.products.length}`, ...p }; }), update: jest.fn(async () => ({})) },
    checkout: { sessions: { create: jest.fn(async (p: any) => { calls.sessions.push(p); return { id: 'cs_1', url: 'https://stripe.test/pagar' }; }) } },
    billingPortal: { sessions: { create: jest.fn(async () => ({ url: 'https://stripe.test/portal' })) } },
    subscriptions: {
      retrieve: jest.fn(async () => { if (!sub) throw new Error('No such subscription'); return sub; }),
      update: jest.fn(async (id: string, p: any) => { if (sub?.failUpdate) throw new Error('tarjeta rechazada'); calls.subUpdates.push({ id, ...p }); return {}; }),
    },
    webhookEndpoints: { list: jest.fn(async () => ({ data: [] })), create: jest.fn(async () => ({ id: 'we_1', secret: 'whsec_prueba' })) },
  };
  let stored = { ...INST };
  const saas: any = {
    appUrl: () => 'https://factu.ejemplo.test', log: jest.fn(async () => {}), patch: jest.fn(async () => {}), isReady: async () => true, plansReady: async () => true,
    get: jest.fn(async () => stored),
    setUsers: jest.fn(async (_id: string, users: number) => (stored = { ...stored, max_users: users })),
    setPlan: jest.fn(async (_id: string, plan: string) => (stored = { ...stored, plan, max_users: saas.usersAfterPlan(stored, plan) })),
    usersAfterPlan: (inst: any, plan: any) => { const inc = defaultUsers('wayp', plan)!, was = defaultUsers('wayp', planOf('wayp', inst.plan))!; return inc >= was ? Math.max(inst.max_users ?? was, inc) : inc; },
  };
  const sb: any = { from: () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: [] }) }) }) }) };
  const adminConfig: any = { updateEnvVars: jest.fn(async (vars: Record<string, string>) => { Object.assign(process.env, vars); }) };
  const svc = new SaasBillingService(sb, saas, {} as any, { sendSaasEmail: jest.fn(async () => {}) } as any, adminConfig);
  (svc as any).client = { key: 'sk_test_x', stripe };
  return { svc, calls, saas, stripe, adminConfig, set: (v: any) => { stored = { ...stored, ...v }; } };
}

const liveSub = (interval: 'month' | 'year', seats = 0) => ({ status: 'active', items: { data: [
  { id: 'si_main', quantity: 1, price: { id: interval === 'year' ? 'ped_y' : 'ped_m', recurring: { interval }, metadata: { saas: 'licencia' } } },
  ...(seats ? [{ id: 'si_seat', quantity: seats, price: { id: interval === 'year' ? 'seat_y' : 'seat_m', recurring: { interval }, metadata: { saas: EXTRA_TAG } } }] : []),
] } });

afterAll(() => { for (const k of KEYS) delete process.env[k]; });

describe('planes de Wayp', () => {
  it('cada plan tiene sus variables de precio y sus usuarios incluidos; OneWay solo tiene el base', () => {
    build();
    expect(envName('wayp', 'STRIPE_PRICE_ID')).toBe('SAAS_WAYP_STRIPE_PRICE_ID');
    expect(envName('wayp', 'STRIPE_PRICE_ID', 'pedidos')).toBe('SAAS_WAYP_PEDIDOS_STRIPE_PRICE_ID');
    expect(envName('oneway', 'STRIPE_PRICE_ID', 'pedidos')).toBe('SAAS_STRIPE_PRICE_ID');
    expect(planOf('wayp', 'pedidos')).toBe('pedidos');
    expect(planOf('wayp', 'otra-cosa')).toBe('base');
    expect(planOf('oneway', 'pedidos')).toBe('base');
    expect(planName('wayp', 'pedidos')).toBe('Wayp Pedidos');
    expect(defaultUsers('wayp')).toBe(2);
    expect(defaultUsers('wayp', 'pedidos')).toBe(4);
    expect(extraUsers('wayp', 'pedidos', 4)).toBe(0);
    expect(extraUsers('wayp', 'pedidos', 6)).toBe(2);
    expect(extraUsers('wayp', 'pedidos', 3)).toBe(0);
    expect(extraUsers('oneway', 'base', 50)).toBe(0);
  });

  it('la licencia de Wayp lleva el plan firmado; la de OneWay no', () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const lic = new (SaasLicensesService as any)();
    jest.spyOn(lic as any, 'privateKey').mockReturnValue(pem);
    const read = (t: string) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString());
    const until = new Date(Date.now() + 86400000);
    expect(read(lic.issue({ instanceId: 'i', tenantName: 'x', kind: 'subscription', validUntil: until, product: 'wayp', maxUsers: 4, tier: 'pedidos' })).tier).toBe('pedidos');
    expect(read(lic.issue({ instanceId: 'i', tenantName: 'x', kind: 'trial', validUntil: until, product: 'wayp', maxUsers: 2, tier: 'base' })).tier).toBe('base');
    expect(read(lic.issue({ instanceId: 'i', tenantName: 'x', kind: 'subscription', validUntil: until })).tier).toBeUndefined();
  });

  it('contratar Wayp Pedidos cobra SU cuota, no la de Wayp; con los usuarios incluidos no hay línea de más', async () => {
    const { svc, calls } = build();
    await svc.payUrl(INST, 'month');
    expect(calls.sessions[0].line_items).toEqual([{ price: 'ped_m', quantity: 1 }]);
    expect(calls.sessions[0].subscription_data.metadata.saas_plan).toBe('pedidos');
  });

  it('con 6 usuarios en Pedidos se cobran 2 comerciales adicionales, al mes o al año según pague', async () => {
    const { svc, calls } = build();
    await svc.payUrl({ ...INST, max_users: 6 }, 'month');
    expect(calls.sessions[0].line_items).toEqual([{ price: 'ped_m', quantity: 1 }, { price: 'seat_m', quantity: 2 }]);
    await svc.payUrl({ ...INST, max_users: 6 }, 'year');
    expect(calls.sessions[1].line_items).toEqual([{ price: 'ped_y', quantity: 1 }, { price: 'seat_y', quantity: 2 }]);
  });

  it('el plan Wayp normal cobra su cuota y, sin precio de usuario adicional, no añade línea', async () => {
    const { svc, calls } = build();
    await svc.payUrl({ ...INST, plan: 'base', max_users: 5 }, 'month');
    expect(calls.sessions[0].line_items).toEqual([{ price: 'base_m', quantity: 1 }]);
  });

  it('sin cuota del plan Pedidos no se puede contratar Pedidos aunque Wayp tenga la suya', async () => {
    const { svc } = build({ SAAS_WAYP_PEDIDOS_STRIPE_PRICE_ID: '' });
    delete process.env.SAAS_WAYP_PEDIDOS_STRIPE_PRICE_ID;
    await expect(svc.payUrl(INST, 'month')).rejects.toThrow(/no está disponible/);
  });

  it('la oferta mensual/anual incluye a los usuarios de más', async () => {
    const { svc } = build();
    const o = await svc.offer({ ...INST, max_users: 6 });
    expect(o).toMatchObject({ month: 179, year: 1850 });
  });

  it('los precios que enseña el panel son los del plan pedido', async () => {
    const { svc } = build();
    expect(await svc.price('wayp', 'pedidos')).toMatchObject({ configured: true, amount: 149, year: 1490, extra: 15, included_users: 4, plan: 'pedidos' });
    expect(await svc.price('wayp', 'base')).toMatchObject({ configured: true, amount: 79, extra: null, included_users: 2 });
  });

  it('«Preparar Stripe» del plan Pedidos crea su producto, sus cuotas y el usuario adicional (mes y año ×12)', async () => {
    const { svc, calls } = build({ SAAS_WAYP_PEDIDOS_STRIPE_PRICE_ID: '', SAAS_WAYP_PEDIDOS_STRIPE_PRICE_YEAR_ID: '', SAAS_WAYP_PEDIDOS_EXTRA_PRICE_ID: '', SAAS_WAYP_PEDIDOS_EXTRA_PRICE_YEAR_ID: '' });
    for (const k of ['SAAS_WAYP_PEDIDOS_STRIPE_PRICE_ID', 'SAAS_WAYP_PEDIDOS_STRIPE_PRICE_YEAR_ID', 'SAAS_WAYP_PEDIDOS_EXTRA_PRICE_ID', 'SAAS_WAYP_PEDIDOS_EXTRA_PRICE_YEAR_ID']) delete process.env[k];
    await svc.setupStripe({ amount: '149', year: '1490', extra: '15' }, 'ignacio', 'wayp', 'pedidos');
    expect(calls.products.map((p: any) => p.name)).toEqual(['Wayp Pedidos', 'Wayp Pedidos · usuario adicional']);
    expect(calls.pricesCreated.map((p: any) => [p.unit_amount, p.recurring.interval])).toEqual([[14900, 'month'], [149000, 'year'], [1500, 'month'], [18000, 'year']]);
    expect(process.env.SAAS_WAYP_PEDIDOS_STRIPE_PRICE_ID).toBe('new1');
    expect(process.env.SAAS_WAYP_PEDIDOS_EXTRA_PRICE_YEAR_ID).toBe('new4');
    expect(process.env.SAAS_WAYP_STRIPE_PRICE_ID).toBe('base_m'); // el plan normal no se toca
  });
});

describe('cambios con el cliente ya pagando', () => {
  it('subir de 4 a 6 usuarios añade 2 comerciales a su suscripción y después cambia la licencia', async () => {
    const { svc, calls, saas, set } = build({}, liveSub('month'));
    set({ stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', status: 'active' });
    const r = await svc.changeUsers(INST.id, 6, 'ignacio');
    expect(calls.subUpdates[0].items).toEqual([{ price: 'seat_m', quantity: 2 }]);
    expect(calls.subUpdates[0].proration_behavior).toBe('create_prorations');
    expect(saas.setUsers).toHaveBeenCalledWith(INST.id, 6, 'ignacio');
    expect(r).toMatchObject({ max_users: 6, billing: 'updated', extra_users: 2 });
  });

  it('quien paga al año recibe el precio anual del usuario adicional', async () => {
    const { svc, calls, set } = build({}, liveSub('year'));
    set({ stripe_subscription_id: 'sub_1', status: 'active' });
    await svc.changeUsers(INST.id, 5, 'ignacio');
    expect(calls.subUpdates[0].items).toEqual([{ price: 'seat_y', quantity: 1 }]);
  });

  it('cambiar la cantidad ajusta la línea que ya tiene; volver a los incluidos la quita', async () => {
    const a = build({}, liveSub('month', 2));
    a.set({ stripe_subscription_id: 'sub_1', status: 'active', max_users: 6 });
    await a.svc.changeUsers(INST.id, 7, 'ignacio');
    expect(a.calls.subUpdates[0].items).toEqual([{ id: 'si_seat', quantity: 3 }]);
    const b = build({}, liveSub('month', 2));
    b.set({ stripe_subscription_id: 'sub_1', status: 'active', max_users: 6 });
    await b.svc.changeUsers(INST.id, 4, 'ignacio');
    expect(b.calls.subUpdates[0].items).toEqual([{ id: 'si_seat', deleted: true }]);
  });

  it('si Stripe falla no se cambia la licencia', async () => {
    const { svc, saas, set } = build({}, { ...liveSub('month'), failUpdate: true });
    set({ stripe_subscription_id: 'sub_1', status: 'active' });
    await expect(svc.changeUsers(INST.id, 6, 'ignacio')).rejects.toThrow(/no se ha cambiado nada/);
    expect(saas.setUsers).not.toHaveBeenCalled();
  });

  it('en prueba (sin suscripción) solo cambia la licencia: se cobrará al contratar', async () => {
    const { svc, calls, saas } = build();
    const r = await svc.changeUsers(INST.id, 6, 'ignacio');
    expect(calls.subUpdates).toHaveLength(0);
    expect(saas.setUsers).toHaveBeenCalled();
    expect(r).toMatchObject({ billing: 'none', extra_users: 2 });
  });

  it('pasar de Wayp a Wayp Pedidos cambia la cuota de su suscripción y sube a 4 usuarios', async () => {
    const sub = { status: 'active', items: { data: [{ id: 'si_main', quantity: 1, price: { id: 'base_m', recurring: { interval: 'month' }, metadata: { saas: 'licencia' } } }] } };
    const { svc, calls, saas, set } = build({}, sub);
    set({ plan: 'base', max_users: 2, stripe_subscription_id: 'sub_1', status: 'active' });
    const r = await svc.changePlan(INST.id, 'pedidos', 'ignacio');
    expect(calls.subUpdates[0].items).toEqual([{ id: 'si_main', price: 'ped_m' }]);
    expect(saas.setPlan).toHaveBeenCalledWith(INST.id, 'pedidos', 'ignacio');
    expect(r).toMatchObject({ plan: 'pedidos', max_users: 4, billing: 'updated' });
  });

  it('bajar de Pedidos a Wayp vuelve a su cuota, quita los comerciales de más y deja 2 usuarios', async () => {
    const { svc, calls, set } = build({}, liveSub('month', 2));
    set({ max_users: 6, stripe_subscription_id: 'sub_1', status: 'active' });
    const r = await svc.changePlan(INST.id, 'base', 'ignacio');
    expect(calls.subUpdates[0].items).toEqual([{ id: 'si_main', price: 'base_m' }, { id: 'si_seat', deleted: true }]);
    expect(r).toMatchObject({ plan: 'base', max_users: 2 });
  });

  it('no deja cambiar de plan a quien paga al año si el plan nuevo no tiene cuota anual', async () => {
    const { svc, saas, set } = build({}, liveSub('year'));
    set({ stripe_subscription_id: 'sub_1', status: 'active' });
    await expect(svc.changePlan(INST.id, 'base', 'ignacio')).rejects.toThrow(/cuota anual/);
    expect(saas.setPlan).not.toHaveBeenCalled();
  });
});
