import { generateKeyPairSync } from 'crypto';
import { SaasLicensesService } from '../saas-licenses.service';
import { SaasService } from '../saas.service';
import { ProvisionerClient } from '../provisioner.client';
import { DAY } from '../saas.util';
import { envName, penv, defaultUsers } from '../saas.products';

const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const main = pair(), other = pair();

/** Base en memoria con altas, filtros y la columna `product` opcional (como antes de la migración 036). */
function fakeDb(rows: any[], withProducts = true) {
  let n = 0;
  const from = (table: string) => {
    const q: any = { filters: [] as [string, string, any][], op: 'select', values: null as any, cols: '' };
    const match = (r: any) => q.filters.every(([k, f, v]: [string, string, any]) => f === 'eq' ? r[k] === v : f === 'in' ? v.includes(r[k]) : f === 'neq' ? r[k] !== v : true);
    const run = () => {
      if (table !== 'saas_instances') return { data: table === 'tenants' ? [{ id: 't1' }] : [], error: null };
      if (!withProducts && (q.cols === 'product' || q.filters.some((f: any) => f[0] === 'product') || (q.values && 'product' in q.values))) return { data: null, error: { message: 'column saas_instances.product does not exist' } };
      if (q.op === 'insert') { const r = { id: `0000000${++n}-1111-4111-8111-111111111111`, notices: {}, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...(withProducts ? { product: 'oneway', max_users: null } : {}), ...q.values }; rows.push(r); return { data: [r], error: null }; }
      const hit = rows.filter(match);
      if (q.op === 'update') { hit.forEach(r => Object.assign(r, q.values)); return { data: hit, error: null }; }
      if (q.op === 'delete') { hit.forEach(r => rows.splice(rows.indexOf(r), 1)); return { data: null, error: null }; }
      return { data: hit, error: null, count: hit.length };
    };
    const one = () => { const r = run(); return { data: (r.data as any[])?.[0] ?? null, error: r.error }; };
    const chain: any = new Proxy({}, { get: (_t, prop: string) => {
      if (prop === 'then') return (res: any) => res(run());
      if (prop === 'single' || prop === 'maybeSingle') return () => Promise.resolve(one());
      if (prop === 'select') return (c?: string) => { if (q.op === 'select') q.cols = c ?? ''; return chain; };
      if (prop === 'update' || prop === 'insert') return (v: any) => { q.op = prop; q.values = v; return chain; };
      if (prop === 'delete') return () => { q.op = 'delete'; return chain; };
      if (['eq', 'in', 'neq'].includes(prop)) return (k: string, v: any) => { q.filters.push([k, prop, v]); return chain; };
      return () => chain;
    } });
    return chain;
  };
  return { from };
}

function fakeProv() {
  const api = (name: string) => ({
    name, configured: () => true,
    capacity: jest.fn(async () => ({ can_create: true, instances: 1, max_instances: 20, mem_available_mb: 9000, disk_free_mb: 90000 })),
    create: jest.fn(async () => ({})), status: jest.fn(async () => ({ status: 'ready' })), setLicense: jest.fn(async () => ({})),
    restart: jest.fn(async () => ({})), remove: jest.fn(async (slug: string) => ({ slug, deleted: true })),
  });
  const apis: any = { oneway: api('oneway'), wayp: api('wayp') };
  return { apis, of: (p = 'oneway') => apis[p], configured: (p = 'oneway') => apis[p].configured() };
}

function build(rows: any[] = [], opts: { withProducts?: boolean } = {}) {
  process.env.LICENSE_PRIVATE_KEY = main.privateKey; delete process.env.SAAS_WAYP_LICENSE_PRIVATE_KEY;
  Object.assign(process.env, { SAAS_INSTANCE_DOMAIN: 'app.test', SAAS_WAYP_INSTANCE_DOMAIN: 'wayp.test', JWT_SECRET: 's'.repeat(40), APP_URL: 'https://main.test', SAAS_OWNER_TENANT_ID: 't1' });
  delete process.env.SAAS_WAYP_DEFAULT_USERS; delete process.env.SAAS_WAYP_TRIAL_DAYS;
  const mails: any[] = [];
  const notifications = { sendSaasEmail: jest.fn(async (m: any) => { mails.push(m); return true; }) };
  const prov = fakeProv();
  const licenses = new SaasLicensesService();
  const svc = new SaasService(fakeDb(rows, opts.withProducts !== false) as any, notifications as any, licenses, prov as any);
  return { svc, prov, licenses, mails, rows };
}

describe('productos', () => {
  it('cada producto lee sus propias variables', () => {
    expect(envName('oneway', 'PROV_URL')).toBe('SAAS_PROV_URL');
    expect(envName('wayp', 'STRIPE_PRICE_ID')).toBe('SAAS_WAYP_STRIPE_PRICE_ID');
    process.env.SAAS_PROV_URL = 'https://uno.test'; process.env.SAAS_WAYP_PROV_URL = 'https://dos.test';
    expect(penv('oneway', 'PROV_URL')).toBe('https://uno.test');
    expect(penv('wayp', 'PROV_URL')).toBe('https://dos.test');
    delete process.env.SAAS_WAYP_DEFAULT_USERS;
    expect(defaultUsers('wayp')).toBe(2);
    expect(defaultUsers('oneway')).toBeNull();
  });

  it('el servidor de instalaciones de Wayp solo cuenta como configurado con sus variables', () => {
    const client = new ProvisionerClient();
    Object.assign(process.env, { SAAS_PROV_URL: 'https://uno.test', SAAS_PROV_SECRET: 'x'.repeat(40) });
    delete process.env.SAAS_WAYP_PROV_URL; delete process.env.SAAS_WAYP_PROV_SECRET;
    expect(client.configured()).toBe(true);
    expect(client.configured('wayp')).toBe(false);
    Object.assign(process.env, { SAAS_WAYP_PROV_URL: 'https://dos.test', SAAS_WAYP_PROV_SECRET: 'y'.repeat(40) });
    expect(client.configured('wayp')).toBe(true);
  });
});

describe('licencias de Wayp', () => {
  it('llevan el producto y el tope de usuarios; las de OneWay no cambian', () => {
    const { licenses } = build();
    const until = new Date(Date.now() + 30 * DAY);
    const wayp = licenses.verify(licenses.issue({ instanceId: 'w1', tenantName: 'Bar', kind: 'subscription', validUntil: until, product: 'wayp', maxUsers: 5 }))!;
    expect(wayp).toMatchObject({ instance_id: 'w1', product: 'wayp', max_users: 5, kind: 'subscription' });
    const one = licenses.verify(licenses.issue({ instanceId: 'o1', tenantName: 'Acme', kind: 'trial', validUntil: until, deleteAfter: until, product: 'oneway', maxUsers: null }))!;
    expect(one.product).toBeUndefined();
    expect(one.max_users).toBeUndefined();
  });

  it('con clave propia de Wayp, cada producto firma con la suya y aquí se reconocen las dos', () => {
    const { licenses } = build();
    process.env.SAAS_WAYP_LICENSE_PRIVATE_KEY = Buffer.from(other.privateKey).toString('base64');
    expect(licenses.publicKeyPem('wayp').trim()).toBe(other.publicKey.trim());
    expect(licenses.publicKeyPem('oneway').trim()).toBe(main.publicKey.trim());
    const until = new Date(Date.now() + DAY);
    expect(licenses.verify(licenses.issue({ instanceId: 'w', tenantName: 'x', kind: 'trial', validUntil: until, product: 'wayp' }))).not.toBeNull();
    expect(licenses.verify(licenses.issue({ instanceId: 'o', tenantName: 'x', kind: 'trial', validUntil: until }))).not.toBeNull();
    delete process.env.SAAS_WAYP_LICENSE_PRIVATE_KEY;
  });
});

describe('alta de una instalación de Wayp desde el panel', () => {
  it('ya pagada: licencia de suscripción con usuarios, en el servidor y el dominio de Wayp, sin fecha de borrado', async () => {
    const { svc, prov, licenses, rows } = build();
    const inst = await svc.createManual({ product: 'wayp', name: 'Ana Pérez', company: 'Bar La Plaza', email: 'ana@plaza.es', months: 12, max_users: 6 }, 'yo');
    expect(inst).toMatchObject({ product: 'wayp', status: 'provisioning', url: 'https://bar-la-plaza.wayp.test', license_kind: 'subscription', max_users: 6, delete_after: null, trial_ends_at: null });
    expect(prov.apis.wayp.create).toHaveBeenCalledTimes(1);
    expect(prov.apis.oneway.create).not.toHaveBeenCalled();
    const sent = prov.apis.wayp.create.mock.calls[0][0];
    expect(licenses.verify(sent.license_key)).toMatchObject({ instance_id: inst.id, product: 'wayp', max_users: 6, kind: 'subscription' });
    // Al terminar de crearse queda activa (no «en prueba») y no entra nunca en el ciclo de borrado.
    await svc.tick();
    expect(rows[0].status).toBe('active');
    await svc.lifecycle(Date.now() + 400 * DAY);
    expect(prov.apis.wayp.remove).not.toHaveBeenCalled();
  });

  it('sin meses empieza en prueba, con los usuarios por defecto', async () => {
    const { svc, prov, licenses } = build();
    const inst = await svc.createManual({ product: 'wayp', name: 'Luis', company: 'Frutas Luis', email: 'luis@frutas.es' }, 'yo');
    expect(inst).toMatchObject({ license_kind: 'trial', max_users: 2 });
    expect(inst.delete_after).toBeTruthy();
    expect(licenses.verify(prov.apis.wayp.create.mock.calls[0][0].license_key)).toMatchObject({ kind: 'trial', max_users: 2 });
  });

  it('el mismo correo puede tener OneWay y Wayp, pero no dos de Wayp', async () => {
    const { svc, rows } = build();
    await svc.createManual({ name: 'Ana', company: 'Acme', email: 'ana@acme.es' }, 'yo');
    await svc.createManual({ product: 'wayp', name: 'Ana', company: 'Acme', email: 'ana@acme.es' }, 'yo');
    expect(rows.map(r => r.product)).toEqual(['oneway', 'wayp']);
    expect(rows.map(r => r.slug)).toEqual(['acme', 'acme']);
    await expect(svc.createManual({ product: 'wayp', name: 'Ana', company: 'Acme', email: 'ana@acme.es' }, 'yo')).rejects.toThrow(/Ya hay una instalación de Wayp/);
  });

  it('sin la migración 036 no se puede dar de alta Wayp y OneWay sigue igual', async () => {
    const { svc, prov, rows } = build([], { withProducts: false });
    await expect(svc.createManual({ product: 'wayp', name: 'Ana', company: 'Acme', email: 'ana@acme.es' }, 'yo')).rejects.toThrow(/036/);
    const inst = await svc.createManual({ name: 'Ana', company: 'Acme', email: 'ana@acme.es' }, 'yo');
    expect(inst.status).toBe('provisioning');
    expect('product' in rows[0]).toBe(false);
    expect(prov.apis.oneway.create).toHaveBeenCalledTimes(1);
    const view = await svc.overview();
    expect(view.products.find(p => p.key === 'wayp')).toMatchObject({ table: false, ready: false });
    expect(view.instances[0].product).toBe('oneway');
  });

  it('rechaza un número de usuarios o de meses que no vale', async () => {
    const { svc } = build();
    await expect(svc.createManual({ product: 'wayp', name: 'Ana', company: 'Acme', email: 'a@acme.es', max_users: 0 }, 'yo')).rejects.toThrow(/usuarios/);
    await expect(svc.createManual({ product: 'wayp', name: 'Ana', company: 'Acme', email: 'a@acme.es', months: 99 }, 'yo')).rejects.toThrow(/meses/);
  });
});

describe('tope de usuarios', () => {
  it('cambiarlo emite la licencia de nuevo con la misma fecha y se la entrega a la instalación', async () => {
    const { svc, prov, licenses, rows } = build();
    const inst = await svc.createManual({ product: 'wayp', name: 'Ana', company: 'Bar', email: 'ana@bar.es', months: 1 }, 'yo');
    await svc.tick();
    const before = rows[0].license_key, until = rows[0].license_valid_until;
    const updated = await svc.setUsers(inst.id, 9, 'yo');
    expect(updated.max_users).toBe(9);
    expect(updated.license_key).not.toBe(before);
    expect(licenses.verify(updated.license_key!)).toMatchObject({ max_users: 9, valid_until: until, kind: 'subscription' });
    expect(prov.apis.wayp.setLicense).toHaveBeenCalledWith('bar', updated.license_key);
    expect(prov.apis.oneway.setLicense).not.toHaveBeenCalled();
  });

  it('una renovación conserva el tope y OneWay no lo admite', async () => {
    const { svc, licenses } = build();
    const w = await svc.createManual({ product: 'wayp', name: 'Ana', company: 'Bar', email: 'ana@bar.es', max_users: 4 }, 'yo');
    await svc.tick();
    const active = await svc.activate(w.id, new Date(Date.now() + 60 * DAY), 'stripe');
    expect(licenses.verify(active.license_key!)).toMatchObject({ max_users: 4, kind: 'subscription', product: 'wayp' });
    const o = await svc.createManual({ name: 'Eva', company: 'Gestoría', email: 'eva@gest.es' }, 'yo');
    await expect(svc.setUsers(o.id, 5, 'yo')).rejects.toThrow(/no lleva tope/);
  });
});

describe('cada producto con su servidor', () => {
  it('si el de Wayp no está configurado, sus instalaciones no se tocan y las de OneWay siguen su ciclo', async () => {
    const past = new Date(Date.now() - DAY).toISOString();
    const row = (id: string, product: string) => ({ id, product, tenant_id: 't1', slug: `${product}-x`, status: 'trial', email: 'a@b.es', company: 'X', license_kind: 'trial', license_valid_until: past, trial_ends_at: past, delete_after: past, notices: {}, delete_warned_at: null, url: 'https://x.test', updated_at: past, created_at: past });
    const { svc, prov, rows } = build([row('11111111-1111-4111-8111-111111111111', 'oneway'), row('22222222-2222-4222-8222-222222222222', 'wayp')]);
    prov.apis.wayp.configured = () => false;
    await svc.lifecycle();
    expect(rows[0].status).toBe('expired');
    expect(rows[1].status).toBe('trial');
    expect(prov.apis.oneway.restart).toHaveBeenCalledWith('oneway-x');
    expect(prov.apis.wayp.restart).not.toHaveBeenCalled();
  });
});
