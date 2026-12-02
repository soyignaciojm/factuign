import { generateKeyPairSync, createSign } from 'crypto';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import axios from 'axios';
import { LicenseService } from './license.service';

jest.mock('axios');
const post = axios.post as jest.Mock;

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PUB = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });

const DAY = 86_400_000;
const T0 = Date.parse('2027-01-01T00:00:00Z');

function sign(payload: any, key = privateKey, alg = 'RS256') {
  const h = Buffer.from(JSON.stringify({ alg, typ: 'JWT' })).toString('base64url');
  const b = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const s = createSign('RSA-SHA256'); s.update(`${h}.${b}`);
  return `${h}.${b}.${s.sign(key, 'base64url')}`;
}
const lic = (over: any = {}, key = privateKey) => sign({
  instance_id: 'inst-1', tenant_name: 'Cliente', plan: 'pro', kind: 'trial',
  valid_until: new Date(T0 + 14 * DAY).toISOString(), issued_at: new Date(T0).toISOString(), ...over,
}, key);

let dir: string;
const KEYS = ['LICENSE_KEY', 'LICENSE_PUBLIC_KEY', 'LICENSE_REQUIRED', 'INSTANCE_ID', 'CONTROL_PLANE_URL', 'LICENSE_STATE_FILE'];

function service(env: Record<string, string>) {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, { LICENSE_STATE_FILE: join(dir, 'state.json'), ...env });
  const svc = new LicenseService({ get: (_k: string, d?: any) => d } as any);
  (svc as any).loadState();
  return svc;
}

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lic-')); post.mockReset(); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); for (const k of KEYS) delete process.env[k]; });

describe('LicenseService', () => {
  const base = { LICENSE_PUBLIC_KEY: PUB, INSTANCE_ID: 'inst-1', LICENSE_REQUIRED: 'true' };

  it('sin licencia no bloquea si no es obligatoria, y bloquea si lo es', () => {
    expect(service({}).view().status).toBe('unconfigured');
    const v = service({ LICENSE_REQUIRED: 'true' }).view();
    expect(v.status).toBe('expired');
    expect(v.reason).toBe('unconfigured');
  });

  it('prueba: el día 13 pasa y avisa de los días que quedan; el día 14 bloquea sin margen', () => {
    const svc = service({ ...base, LICENSE_KEY: lic() });
    const d13 = svc.view(T0 + 13 * DAY);
    expect(d13.status).toBe('valid');
    expect(d13.kind).toBe('trial');
    expect(d13.days_left).toBe(1);
    expect(svc.view(T0 + 3.5 * DAY).days_left).toBe(11);
    const d14 = svc.view(T0 + 14 * DAY + 1000);
    expect(d14.status).toBe('expired');
    expect(d14.reason).toBe('trial_ended');
    expect(d14.delete_after).toBe(new Date(T0 + 14 * DAY).toISOString());
  });

  it('rechaza una licencia firmada con otra clave, de otra instalación o con otro algoritmo', () => {
    expect(service({ ...base, LICENSE_KEY: lic({}, other.privateKey) }).view().reason).toBe('invalid');
    expect(service({ ...base, LICENSE_KEY: lic({ instance_id: 'otra' }) }).view().reason).toBe('invalid');
    expect(service({ ...base, LICENSE_KEY: sign({ instance_id: 'inst-1', valid_until: new Date(T0 + DAY).toISOString() }, privateKey, 'none') }).view().reason).toBe('invalid');
    expect(service({ ...base, LICENSE_KEY: 'no-es-una-licencia' }).view().status).toBe('expired');
  });

  it('suscripción: tras caducar hay margen solo si hubo comprobación en línea, y sobrevive al reinicio', async () => {
    const key = lic({ kind: 'subscription' });
    const env = { ...base, LICENSE_KEY: key, CONTROL_PLANE_URL: 'https://licencias.test' };
    expect(service(env).view(T0 + 14 * DAY + 3_600_000).status).toBe('expired');

    post.mockResolvedValue({ data: { status: 'valid' } });
    const svc = service(env);
    await svc.checkLicense();
    expect(post).toHaveBeenCalledWith('https://licencias.test/api/licenses/verify', { license_key: key }, expect.anything());
    expect(svc.view(T0 + 14 * DAY + 3_600_000).status).toBe('grace');

    const reiniciada = service(env);
    expect(reiniciada.view(T0 + 14 * DAY + 3_600_000).status).toBe('grace');
    const v = reiniciada.view(T0 + 14 * DAY + 73 * 3_600_000);
    expect(v.status).toBe('expired');
    expect(v.reason).toBe('payment');
  });

  it('revocada por el servidor de licencias: bloquea aunque la fecha siga en vigor, y se levanta al reactivar', async () => {
    const env = { ...base, LICENSE_KEY: lic({ kind: 'subscription' }), CONTROL_PLANE_URL: 'https://licencias.test' };
    const svc = service(env);
    post.mockResolvedValue({ data: { status: 'revoked', reason: 'payment' } });
    await svc.checkLicense();
    expect(svc.view(T0 + DAY).status).toBe('expired');
    expect(svc.view(T0 + DAY).reason).toBe('payment');
    expect(service(env).view(T0 + DAY).status).toBe('expired');

    post.mockResolvedValue({ data: { status: 'valid' } });
    await svc.checkLicense();
    expect(svc.view(T0 + DAY).status).toBe('valid');
  });

  it('adopta la licencia renovada que envía el servidor, pero no una falsa', async () => {
    const env = { ...base, LICENSE_KEY: lic(), CONTROL_PLANE_URL: 'https://licencias.test' };
    const renovada = lic({ kind: 'subscription', valid_until: new Date(T0 + 45 * DAY).toISOString() });
    const svc = service(env);
    post.mockResolvedValue({ data: { status: 'valid', license_key: renovada } });
    await svc.checkLicense();
    expect(svc.view(T0 + 20 * DAY).status).toBe('valid');
    expect(svc.view(T0 + 20 * DAY).kind).toBe('subscription');
    expect(service(env).view(T0 + 20 * DAY).status).toBe('valid');

    const svc2 = service({ ...env, LICENSE_STATE_FILE: join(dir, 'otro.json') });
    post.mockResolvedValue({ data: { status: 'valid', license_key: lic({ valid_until: new Date(T0 + 900 * DAY).toISOString() }, other.privateKey) } });
    await svc2.checkLicense();
    expect(svc2.view(T0 + 20 * DAY).status).toBe('expired');
  });

  it('sin red sigue con la comprobación local', async () => {
    const svc = service({ ...base, LICENSE_KEY: lic(), CONTROL_PLANE_URL: 'https://licencias.test' });
    post.mockRejectedValue(new Error('sin red'));
    await svc.checkLicense();
    expect(svc.view(T0 + DAY).status).toBe('valid');
  });
});
