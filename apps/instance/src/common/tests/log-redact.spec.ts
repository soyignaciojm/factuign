import { cleanUrl, logRequest, LOG_REDACT } from '../log-redact';

describe('Registros sin sesiones ni claves', () => {
  it('oculta el valor de token, key y parecidos en la dirección', () => {
    expect(cleanUrl('/v1/invoices/1/pdf?token=eyJabc.def&x=1')).toBe('/v1/invoices/1/pdf?token=[oculto]&x=1');
    expect(cleanUrl('/v1/mcp/sse?key=secreta')).toBe('/v1/mcp/sse?key=[oculto]');
    expect(cleanUrl('/v1/google-calendar/callback?code=4/abc&state=s')).toBe('/v1/google-calendar/callback?code=[oculto]&state=s');
    expect(cleanUrl('/v1/clients?search=token')).toBe('/v1/clients?search=token');
  });
  it('limpia también los parámetros ya separados', () => {
    const r = logRequest({ url: '/a?token=x', query: { token: 'x', page: '2' } });
    expect(r).toEqual({ url: '/a?token=[oculto]', query: { token: '[oculto]', page: '2' } });
  });
  it('la cabecera de sesión está en la lista de lo que se oculta', () => {
    expect(LOG_REDACT.paths).toContain('req.headers.authorization');
  });
});
