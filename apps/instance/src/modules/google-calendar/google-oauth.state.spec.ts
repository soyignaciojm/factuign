import { GoogleOAuthService } from './google-oauth.service';

const svc = () => new GoogleOAuthService({ get: (k: string) => (k === 'JWT_SECRET' ? 'clave-de-pruebas-de-32-caracteres!!' : undefined) } as any, {} as any);

describe('GoogleOAuthService state', () => {
  it('acepta un state firmado por nosotros', () => {
    const s = svc();
    expect(s.verifyState(s.signState('negocio-1'))).toBe('negocio-1');
  });
  it('rechaza un state sin firma (solo el id del negocio)', () => {
    expect(() => svc().verifyState('negocio-1')).toThrow();
  });
  it('rechaza un state con el negocio cambiado', () => {
    const s = svc();
    const [, exp, sig] = s.signState('negocio-1').split('.');
    expect(() => s.verifyState(`negocio-2.${exp}.${sig}`)).toThrow();
  });
  it('rechaza un state caducado', () => {
    const s = svc();
    const old = s.signState('negocio-1', Date.now() - 20 * 60_000);
    expect(() => s.verifyState(old)).toThrow();
  });
});
