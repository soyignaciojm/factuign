import { BadRequestException } from '@nestjs/common';

/**
 * Variables que se pueden cambiar desde Ajustes. Todo lo demás (Supabase, licencia,
 * puerto, dirección de la instalación…) lo fija quien instala y no se toca desde la aplicación.
 */
export const EDITABLE_ENV_KEYS: ReadonlySet<string> = new Set([
  'STRIPE_SECRET_KEY', 'STRIPE_PUBLISHABLE_KEY', 'STRIPE_WEBHOOK_SECRET',
  'YCLOUD_API_KEY', 'YCLOUD_PHONE_NUMBER_ID', 'YCLOUD_WABA_ID',
  'SYSTEME_IO_MCP_KEY', 'SYSTEME_IO_LEAD_TAG',
  'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'SMTP_FROM_NAME',
  'IMAP_HOST', 'IMAP_PORT', 'IMAP_USER', 'IMAP_PASS', 'IMAP_SYNC',
  'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GOOGLE_AI_API_KEY',
  'APIFY_TOKEN',
  'GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_OAUTH_REDIRECT_URI',
  'AI_REPORT_ROLE', 'AI_REPORT_INSTRUCTIONS', 'CREDIT_NOTE_PREFIX', 'LEAD_NOTIFY_EMAIL',
  // Panel de licencias (OneWay y Wayp): precios y aviso de pagos que crea el propio programa en Stripe.
  'SAAS_STRIPE_WEBHOOK_SECRET',
  'SAAS_STRIPE_PRICE_ID', 'SAAS_STRIPE_PRICE_YEAR_ID', 'SAAS_SETUP_FEE', 'SAAS_SETUP_FEE_YEARLY',
  'SAAS_WAYP_STRIPE_PRICE_ID', 'SAAS_WAYP_STRIPE_PRICE_YEAR_ID', 'SAAS_WAYP_SETUP_FEE', 'SAAS_WAYP_SETUP_FEE_YEARLY',
  'SAAS_WAYP_EXTRA_PRICE_ID', 'SAAS_WAYP_EXTRA_PRICE_YEAR_ID',
  'SAAS_WAYP_PEDIDOS_STRIPE_PRICE_ID', 'SAAS_WAYP_PEDIDOS_STRIPE_PRICE_YEAR_ID', 'SAAS_WAYP_PEDIDOS_SETUP_FEE', 'SAAS_WAYP_PEDIDOS_SETUP_FEE_YEARLY',
  'SAAS_WAYP_PEDIDOS_EXTRA_PRICE_ID', 'SAAS_WAYP_PEDIDOS_EXTRA_PRICE_YEAR_ID',
]);

/** Textos largos que sí pueden llevar varias líneas. */
const MULTILINE_KEYS: ReadonlySet<string> = new Set(['AI_REPORT_ROLE', 'AI_REPORT_INSTRUCTIONS']);

const SAFE_BARE = /^[A-Za-z0-9_@%+=:,./-]+$/;

/** Devuelve el valor tal como debe escribirse en el fichero para que dotenv lo lea idéntico. */
export function encodeEnvValue(key: string, value: string): string {
  if (value.includes('\0')) throw new BadRequestException(`El valor de ${key} no es válido`);

  if (MULTILINE_KEYS.has(key)) {
    // Entre comillas dobles dotenv convierte \n en salto de línea; las comillas dobles no se pueden escapar.
    const text = value.replace(/\r\n?/g, '\n').replace(/"/g, '”').replace(/\\/g, '/');
    return `"${text.replace(/\n/g, '\\n')}"`;
  }

  if (/[\r\n]/.test(value)) throw new BadRequestException(`El valor de ${key} no puede tener saltos de línea`);
  if (SAFE_BARE.test(value)) return value;
  if (!value.includes("'")) return `'${value}'`;
  if (!value.includes('"') && !value.includes('\\')) return `"${value}"`;
  if (!value.includes('`')) return `\`${value}\``;
  throw new BadRequestException(`El valor de ${key} mezcla comillas que no se pueden guardar`);
}

/**
 * Aplica los cambios al contenido de un .env y devuelve el contenido nuevo.
 * Rechaza cualquier variable que no esté en la lista de editables.
 */
export function applyEnvVars(content: string, vars: Record<string, string>): { content: string; applied: Record<string, string> } {
  const lines = content.replace(/\n+$/, '').split('\n');
  const applied: Record<string, string> = {};

  for (const [key, raw] of Object.entries(vars)) {
    if (raw === undefined || raw === null || raw === '') continue;
    if (!EDITABLE_ENV_KEYS.has(key)) throw new BadRequestException(`La variable ${key} no se puede cambiar desde la aplicación`);
    const value = String(raw);
    const line = `${key}=${encodeEnvValue(key, value)}`;

    const at = lines.findIndex((l) => l.startsWith(`${key}=`));
    if (at >= 0) lines[at] = line;
    else lines.push(line);
    applied[key] = MULTILINE_KEYS.has(key) ? value.replace(/\r\n?/g, '\n').replace(/"/g, '”').replace(/\\/g, '/') : value;
  }

  return { content: lines.join('\n').trim() + '\n', applied };
}
