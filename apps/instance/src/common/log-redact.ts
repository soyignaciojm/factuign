/**
 * Lo que no debe quedar escrito en los registros: sesiones, claves y firmas.
 * Los registros los puede leer más gente (y más programas) que la base de datos.
 */
export const LOG_REDACT = {
  paths: [
    'req.headers.authorization', 'req.headers.cookie', 'req.headers["x-api-key"]',
    'req.headers["stripe-signature"]', 'req.headers["x-signature"]', 'req.headers["x-webhook-signature"]',
    'res.headers["set-cookie"]',
  ],
  censor: '[oculto]',
};

const SECRET_PARAMS = /([?&](?:token|key|access_token|refresh_token|code|apikey|api_key)=)[^&#]*/gi;

/** Quita de una dirección el valor de los parámetros que llevan una sesión o una clave. */
export function cleanUrl(url: unknown): string {
  return String(url ?? '').replace(SECRET_PARAMS, '$1[oculto]');
}

/** La petición, tal como se escribe en el registro, sin sesiones ni claves en la dirección. */
export function logRequest(req: any) {
  if (!req || typeof req !== 'object') return req;
  if (req.url) req.url = cleanUrl(req.url);
  if (req.query && typeof req.query === 'object') {
    for (const k of Object.keys(req.query)) if (/^(token|key|access_token|refresh_token|code|apikey|api_key)$/i.test(k)) req.query[k] = '[oculto]';
  }
  return req;
}
