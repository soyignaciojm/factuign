import { generateKeyPairSync, createVerify, createHmac, createHash } from 'crypto';
import { SaasLicensesService } from '../saas-licenses.service';
import { provSigningString } from '../provisioner.client';
import { SaasService } from '../saas.service';
import { DAY, HOUR, slugify, validSlug, normalizeEmail, emailHash, signToken, readToken, lifecycleStep } from '../saas.util';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });

describe('utilidades', () => {
  it('convierte el nombre de la empresa en un nombre de instalación válido', () => {
    expect(slugify('Gestoría López & Hijos, S.L.')).toBe('gestoria-lopez-hijos');
    expect(slugify('Ñu')).toMatch(/^cliente-/);
    for (const name of ['www', 'A', '!!!', 'Demo', 'x'.repeat(80), 'Peluquería  Ana--María']) expect(validSlug(slugify(name))).toBe(true);
  });

  it('reconoce el mismo correo aunque se disfrace', () => {
    expect(normalizeEmail('Ana.Perez+prueba2@GMail.com')).toBe('anaperez@gmail.com');
    expect(normalizeEmail('ana.perez+x@empresa.es')).toBe('ana.perez@empresa.es');
    expect(emailHash('a.b+1@gmail.com', 's')).toBe(emailHash('AB@googlemail.com', 's'));
    expect(emailHash('a@b.es', 's')).not.toBe(emailHash('a@b.es', 'otro'));
  });

  it('los enlaces firmados caducan y no valen para otro uso', () => {
    const t = signToken('id-1', 'entrar', 'secreto', HOUR, 1000);
    expect(readToken(t, 'entrar', 'secreto', 2000)).toBe('id-1');
    expect(readToken(t, 'pagar', 'secreto', 2000)).toBeNull();
    expect(readToken(t, 'entrar', 'otro', 2000)).toBeNull();
    expect(readToken(t, 'entrar', 'secreto', 1000 + 2 * HOUR)).toBeNull();
    expect(readToken(t.replace('id-1', 'id-2'), 'entrar', 'secreto', 2000)).toBeNull();
  });
});

describe('licencias', () => {
  const svc = new SaasLicensesService();
  beforeAll(() => { process.env.LICENSE_PRIVATE_KEY = privateKey.replace(/\n/g, '\\n'); });

  it('emite una licencia que la instalación puede comprobar con la clave pública', () => {
    const until = new Date(Date.now() + 14 * DAY);
    const token = svc.issue({ instanceId: 'abc', tenantName: 'Acme', kind: 'trial', validUntil: until, deleteAfter: until });
    const [head, body, sig] = token.split('.');
    const v = createVerify('RSA-SHA256'); v.update(`${head}.${body}`);
    expect(v.verify(publicKey, Buffer.from(sig, 'base64url'))).toBe(true);
    expect(svc.publicKeyPem().trim()).toBe(publicKey.trim());
    const payload = svc.verify(token)!;
    expect(payload).toMatchObject({ instance_id: 'abc', kind: 'trial', valid_until: until.toISOString(), delete_after: until.toISOString() });
  });

  it('rechaza una licencia manipulada o firmada con otra clave', () => {
    const token = svc.issue({ instanceId: 'abc', tenantName: 'Acme', kind: 'subscription', validUntil: new Date(Date.now() + DAY) });
    const [head, , sig] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ instance_id: 'abc', valid_until: '2099-01-01T00:00:00Z' })).toString('base64url');
    expect(svc.verify(`${head}.${forged}.${sig}`)).toBeNull();
    expect(svc.verify('a.b.c')).toBeNull();
    expect(svc.verify(token)!.delete_after).toBeUndefined();
  });

  it('la clave también se admite en base64', () => {
    process.env.LICENSE_PRIVATE_KEY = Buffer.from(privateKey).toString('base64');
    expect(svc.configured()).toBe(true);
    expect(svc.publicKeyPem().trim()).toBe(publicKey.trim());
  });
});

describe('órdenes al servidor de instalaciones', () => {
  it('firma instante, número de un solo uso, método, ruta y huella del cuerpo', () => {
    const body = '{"slug":"acme"}';
    const s = provSigningString('1700000000', 'n'.repeat(32), 'post', '/instances', body);
    expect(s).toBe(`1700000000.${'n'.repeat(32)}.POST./instances.${createHash('sha256').update(body).digest('hex')}`);
    expect(createHmac('sha256', 'x').update(s).digest('hex')).toHaveLength(64);
  });
});

describe('ciclo de la prueba', () => {
  const now = Date.parse('2026-12-10T10:00:00Z');
  const base = { license_kind: 'trial' as const, notices: {}, delete_warned_at: null, delete_after: null };
  const trial = (left: number, extra: any = {}) => ({ ...base, status: 'trial' as const, trial_ends_at: new Date(now + left).toISOString(), ...extra });

  it('avisa a 7, 3 y 1 día, una vez cada aviso', () => {
    expect(lifecycleStep(trial(10 * DAY), now)).toEqual({ do: 'none' });
    expect(lifecycleStep(trial(6.5 * DAY), now)).toEqual({ do: 'notice', days: 7 });
    expect(lifecycleStep(trial(6.5 * DAY, { notices: { '7': 'x' } }), now)).toEqual({ do: 'none' });
    expect(lifecycleStep(trial(2.2 * DAY, { notices: { '7': 'x' } }), now)).toEqual({ do: 'notice', days: 3 });
    expect(lifecycleStep(trial(0.5 * DAY, { notices: { '7': 'x', '3': 'x' } }), now)).toEqual({ do: 'notice', days: 1 });
    expect(lifecycleStep(trial(0.5 * DAY, { notices: { '1': 'x' } }), now)).toEqual({ do: 'none' });
  });

  it('al llegar la fecha la prueba termina', () => {
    expect(lifecycleStep(trial(-1000), now)).toEqual({ do: 'expire' });
  });

  it('solo borra si hace al menos 24 h que salió el aviso de borrado', () => {
    const expired = (extra: any) => ({ ...base, status: 'expired' as const, trial_ends_at: new Date(now - HOUR).toISOString(), delete_after: new Date(now - HOUR).toISOString(), ...extra });
    expect(lifecycleStep(expired({}), now)).toEqual({ do: 'warn_delete' });
    expect(lifecycleStep(expired({ delete_warned_at: new Date(now - 5 * HOUR).toISOString() }), now)).toEqual({ do: 'none' });
    expect(lifecycleStep(expired({ delete_warned_at: new Date(now - 25 * HOUR).toISOString() }), now)).toEqual({ do: 'delete' });
  });

  it('con días de cortesía avisa de que ha terminado y espera a la fecha de borrado', () => {
    const inst = { ...base, status: 'expired' as const, trial_ends_at: new Date(now - HOUR).toISOString(), delete_after: new Date(now + 3 * DAY).toISOString(), delete_warned_at: new Date(now - 3 * DAY).toISOString() };
    expect(lifecycleStep(inst, now)).toEqual({ do: 'notice_expired' });
    expect(lifecycleStep({ ...inst, notices: { expired: 'x' } }, now)).toEqual({ do: 'none' });
  });

  it('una instalación de pago o suspendida nunca entra en el borrado', () => {
    expect(lifecycleStep({ ...base, license_kind: 'subscription', status: 'active', trial_ends_at: new Date(now - 30 * DAY).toISOString() }, now)).toEqual({ do: 'none' });
    expect(lifecycleStep({ ...base, status: 'suspended', trial_ends_at: new Date(now - 30 * DAY).toISOString(), delete_after: new Date(now - 30 * DAY).toISOString(), delete_warned_at: new Date(now - 40 * DAY).toISOString() } as any, now)).toEqual({ do: 'none' });
  });
});

/** Base de datos mínima en memoria con la forma de las llamadas que hace el servicio. */
function fakeDb(rows: any[]) {
  const events: any[] = [];
  const from = (table: string) => {
    const q: any = { table, filters: [] as [string, string, any][], op: 'select', values: null as any };
    const match = (r: any) => q.filters.every(([k, f, v]: [string, string, any]) => f === 'eq' ? r[k] === v : f === 'in' ? v.includes(r[k]) : f === 'neq' ? r[k] !== v : f === 'lt' ? r[k] < v : f === 'gte' ? r[k] >= v : true);
    const run = () => {
      if (table !== 'saas_instances') { if (q.op === 'insert') events.push(q.values); return { data: [], error: null }; }
      const hit = rows.filter(match);
      if (q.op === 'update') { hit.forEach(r => Object.assign(r, q.values)); return { data: hit, error: null }; }
      if (q.op === 'delete') { hit.forEach(r => rows.splice(rows.indexOf(r), 1)); return { data: null, error: null }; }
      return { data: hit, error: null, count: hit.length };
    };
    const one = () => { const r = run(); return { data: (r.data as any[])?.[0] ?? null, error: null }; };
    const chain: any = new Proxy({}, { get: (_t, prop: string) => {
      if (prop === 'then') return (res: any) => res(run());
      if (prop === 'single' || prop === 'maybeSingle') return () => Promise.resolve(one());
      if (prop === 'update' || prop === 'insert') return (v: any) => { q.op = prop; q.values = v; return chain; };
      if (prop === 'delete') return () => { q.op = 'delete'; return chain; };
      if (['eq', 'in', 'neq', 'lt', 'gte'].includes(prop)) return (k: string, v: any) => { q.filters.push([k, prop, v]); return chain; };
      return () => chain;
    } });
    return chain;
  };
  return { from, events };
}

describe('borrado de una prueba terminada', () => {
  const noon = Date.parse('2026-12-10T11:00:00Z'); // mediodía en Madrid: hora de enviar avisos
  const row = (extra: any) => ({ id: '11111111-1111-4111-8111-111111111111', tenant_id: 't', slug: 'acme', status: 'expired', name: 'Ana', company: 'Acme', email: 'ana@acme.es', phone: null, email_hash: 'h',
    url: 'https://acme.app.test', license_key: 'k', license_kind: 'trial', license_valid_until: new Date(noon - HOUR).toISOString(), trial_ends_at: new Date(noon - HOUR).toISOString(),
    delete_after: new Date(noon - HOUR).toISOString(), notices: {}, delete_warned_at: null, provision_error: null, updated_at: new Date(noon).toISOString(), created_at: new Date(noon - 14 * DAY).toISOString(), ...extra });

  function build(rows: any[], mailOk = true) {
    const db = fakeDb(rows);
    const mails: any[] = [];
    const notifications = { sendSaasEmail: jest.fn(async (m: any) => { mails.push(m); return mailOk; }) };
    const prov = { configured: () => true, remove: jest.fn(async (slug: string) => ({ slug, deleted: true, containers_left: 0, volumes_left: 0, networks_left: 0, directory_left: false, at: 'x' })), restart: jest.fn(async () => ({})), capacity: jest.fn(async () => ({ can_create: true })) };
    (prov as any).of = () => prov;
    const licenses = { configured: () => true };
    process.env.SAAS_INSTANCE_DOMAIN = 'app.test'; process.env.JWT_SECRET = 's'.repeat(40); process.env.APP_URL = 'https://main.test';
    const svc = new SaasService(db as any, notifications as any, licenses as any, prov as any);
    return { svc, prov, mails, rows };
  }

  it('si nunca salió el aviso, avisa y aplaza: no borra', async () => {
    const { svc, prov, mails, rows } = build([row({})]);
    await svc.lifecycle(noon);
    expect(prov.remove).not.toHaveBeenCalled();
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toBe('ana@acme.es');
    expect(rows[0].status).toBe('expired');
    expect(rows[0].delete_warned_at).toBeTruthy();
    expect(Date.parse(rows[0].delete_after)).toBeGreaterThan(noon + DAY);
  });

  it('si el correo de aviso falla, ni borra ni lo da por avisado', async () => {
    const { svc, prov, rows } = build([row({})], false);
    await svc.lifecycle(noon);
    expect(prov.remove).not.toHaveBeenCalled();
    expect(rows[0].delete_warned_at).toBeNull();
  });

  it('con el aviso enviado hace más de 24 h, borra todo y solo deja la huella del correo', async () => {
    const { svc, prov, mails, rows } = build([row({ delete_warned_at: new Date(noon - 3 * DAY).toISOString(), notices: { '3': 'x', '1': 'x' } })]);
    await svc.lifecycle(noon);
    expect(prov.remove).toHaveBeenCalledWith('acme');
    expect(rows[0]).toMatchObject({ status: 'deleted', name: null, company: null, email: null, phone: null, url: null, license_key: null, email_hash: 'h' });
    expect(rows[0].deletion_report.deleted).toBe(true);
    expect(mails.some(m => m.to === 'ana@acme.es' && /borrad/i.test(m.subject))).toBe(true);
  });

  it('si el servidor no confirma el borrado, la deja pendiente y no borra los datos del titular', async () => {
    const { svc, prov, rows } = build([row({ delete_warned_at: new Date(noon - 3 * DAY).toISOString() })]);
    prov.remove.mockRejectedValueOnce(new Error('sin conexión'));
    await svc.lifecycle(noon);
    expect(rows[0].status).toBe('deleting');
    expect(rows[0].email).toBe('ana@acme.es');
  });

  it('no toca una instalación de pago ni una suspendida por impago', async () => {
    const { svc, prov, mails } = build([row({ status: 'active', license_kind: 'subscription' }), row({ id: '22222222-2222-4222-8222-222222222222', slug: 'beta', status: 'suspended' })]);
    await svc.lifecycle(noon);
    expect(prov.remove).not.toHaveBeenCalled();
    expect(mails).toHaveLength(0);
  });
});
