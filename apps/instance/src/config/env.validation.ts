import { z } from 'zod';

export const envSchema = z.object({
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_KEY: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  // Zona horaria con la que se programan los envíos de las campañas.
  BUSINESS_TZ: z.string().optional(),
  JWT_EXPIRY: z.string().default('15m'),
  JWT_REFRESH_EXPIRY: z.string().default('7d'),
  STRIPE_SECRET_KEY: z.string().default(''),
  STRIPE_PUBLISHABLE_KEY: z.string().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().default(''),
  YCLOUD_API_KEY: z.string().default(''),
  YCLOUD_WEBHOOK_SECRET: z.string().default(''),
  YCLOUD_BASE_URL: z.string().default('https://api.ycloud.com/v2'),
  SYSTEME_IO_WEBHOOK_SECRET: z.string().default(''),
  SYSTEME_IO_MCP_KEY: z.string().default(''),
  // Prospección (búsqueda de negocios): PROSPECTING=on la enciende en esta instalación; la clave de Apify se guarda desde la pantalla.
  PROSPECTING: z.string().default(''),
  APIFY_TOKEN: z.string().default(''),
  SYSTEME_IO_LEAD_TAG: z.string().default(''),
  LEAD_NOTIFY_EMAIL: z.string().default(''),
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().default(6379),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(4000),
  LISTEN_HOST: z.string().default(''),
  LOG_LEVEL: z.string().default('info'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173'),
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  SMTP_FROM: z.string().default('noreply@factuign.com'),
  // Correo entrante (IMAP). Vacío = mismos datos que el correo saliente, cambiando smtp. por imap.
  IMAP_HOST: z.string().default(''),
  IMAP_PORT: z.string().default(''),
  IMAP_USER: z.string().default(''),
  IMAP_PASS: z.string().default(''),
  IMAP_SYNC: z.string().default(''),
  // `off` pausa la recogida de transcripciones de Google Meet.
  MEET_TRANSCRIPTS: z.string().default(''),
  APP_URL: z.string().default('http://localhost:4000'),
  LICENSE_KEY:            z.string().default(''),
  LICENSE_PUBLIC_KEY:     z.string().default(''),
  CONTROL_PLANE_URL:      z.string().default('https://cp.factuign.com'),
  LICENSE_CHECK_INTERVAL_H: z.coerce.number().default(24),
  LICENSE_GRACE_PERIOD_H:   z.coerce.number().default(72),
  // Clave de Claude (Anthropic): con ella, Claude contesta en todo lo que es texto y OpenAI queda de reserva.
  ANTHROPIC_API_KEY: z.string().default(''),
  OPENAI_API_KEY: z.string().default(''),
  // IA de apoyo de Google (Gemini): contesta el agente cuando OpenAI no puede.
  GOOGLE_AI_API_KEY: z.string().default(''),
  // Modelo de OpenAI del agente de WhatsApp y del chat web (vacío = gpt-4o-mini)
  WHATSAPP_AGENT_MODEL: z.string().default(''),
  MCP_API_KEY: z.string().default(''),
  YCLOUD_WHATSAPP_NUMBER: z.string().default(''),
  YCLOUD_PHONE_NUMBER_ID: z.string().default(''),
  YCLOUD_WABA_ID: z.string().default(''),
  GOOGLE_OAUTH_CLIENT_ID: z.string().default(''),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().default(''),
  GOOGLE_OAUTH_REDIRECT_URI: z.string().default(''),
  // Licencias de clientes (pruebas de 14 días en instalaciones independientes). Vacío = desactivado.
  LICENSE_PRIVATE_KEY: z.string().default(''),
  SAAS_PROV_URL: z.string().default(''),
  SAAS_PROV_SECRET: z.string().default(''),
  SAAS_INSTANCE_DOMAIN: z.string().default(''),
  SAAS_OWNER_TENANT_ID: z.string().default(''),
  SAAS_FORM_ORIGINS: z.string().default(''),
  SAAS_TERMS_URL: z.string().default(''),
  SAAS_NOTIFY_EMAIL: z.string().default(''),
  SAAS_TRIAL_DAYS: z.string().default(''),
  SAAS_GRACE_DAYS: z.string().default(''),
  SAAS_MAX_SIGNUPS_DAY: z.string().default(''),
  SAAS_STRIPE_PRICE_ID: z.string().default(''),
  SAAS_STRIPE_PRICE_YEAR_ID: z.string().default(''),
  SAAS_SETUP_FEE: z.string().default(''),
  SAAS_SETUP_FEE_YEARLY: z.string().default(''),
  SAAS_STRIPE_WEBHOOK_SECRET: z.string().default(''),
  // Licencias de Wayp: otro servidor de instalaciones, con su dominio y sus precios. Vacío = desactivado.
  SAAS_WAYP_PROV_URL: z.string().default(''),
  SAAS_WAYP_PROV_SECRET: z.string().default(''),
  SAAS_WAYP_INSTANCE_DOMAIN: z.string().default(''),
  SAAS_WAYP_LICENSE_PRIVATE_KEY: z.string().default(''),
  SAAS_WAYP_TRIAL_DAYS: z.string().default(''),
  SAAS_WAYP_DEFAULT_USERS: z.string().default(''),
  SAAS_WAYP_STRIPE_PRICE_ID: z.string().default(''),
  SAAS_WAYP_STRIPE_PRICE_YEAR_ID: z.string().default(''),
  SAAS_WAYP_SETUP_FEE: z.string().default(''),
  SAAS_WAYP_SETUP_FEE_YEARLY: z.string().default(''),
  SAAS_WAYP_EXTRA_PRICE_ID: z.string().default(''),
  SAAS_WAYP_EXTRA_PRICE_YEAR_ID: z.string().default(''),
  // Plan «Wayp Pedidos»: sus propios precios y usuarios incluidos.
  SAAS_WAYP_PEDIDOS_STRIPE_PRICE_ID: z.string().default(''),
  SAAS_WAYP_PEDIDOS_STRIPE_PRICE_YEAR_ID: z.string().default(''),
  SAAS_WAYP_PEDIDOS_SETUP_FEE: z.string().default(''),
  SAAS_WAYP_PEDIDOS_SETUP_FEE_YEARLY: z.string().default(''),
  SAAS_WAYP_PEDIDOS_DEFAULT_USERS: z.string().default(''),
  SAAS_WAYP_PEDIDOS_EXTRA_PRICE_ID: z.string().default(''),
  SAAS_WAYP_PEDIDOS_EXTRA_PRICE_YEAR_ID: z.string().default(''),
}); 

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>) {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    throw new Error(`Config validation error: ${result.error.message}`);
  }
  return result.data;
}
// Note: appended by setup — license fields are optional until control-plane is configured
