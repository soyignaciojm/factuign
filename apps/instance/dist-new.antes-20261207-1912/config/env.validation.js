"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.envSchema = void 0;
exports.validateEnv = validateEnv;
const zod_1 = require("zod");
exports.envSchema = zod_1.z.object({
    SUPABASE_URL: zod_1.z.string().url(),
    SUPABASE_ANON_KEY: zod_1.z.string().min(1),
    SUPABASE_SERVICE_KEY: zod_1.z.string().min(1),
    JWT_SECRET: zod_1.z.string().min(32),
    BUSINESS_TZ: zod_1.z.string().optional(),
    JWT_EXPIRY: zod_1.z.string().default('15m'),
    JWT_REFRESH_EXPIRY: zod_1.z.string().default('7d'),
    STRIPE_SECRET_KEY: zod_1.z.string().default(''),
    STRIPE_PUBLISHABLE_KEY: zod_1.z.string().default(''),
    STRIPE_WEBHOOK_SECRET: zod_1.z.string().default(''),
    YCLOUD_API_KEY: zod_1.z.string().default(''),
    YCLOUD_BASE_URL: zod_1.z.string().default('https://api.ycloud.com/v2'),
    SYSTEME_IO_WEBHOOK_SECRET: zod_1.z.string().default(''),
    SYSTEME_IO_MCP_KEY: zod_1.z.string().default(''),
    SYSTEME_IO_LEAD_TAG: zod_1.z.string().default(''),
    LEAD_NOTIFY_EMAIL: zod_1.z.string().default(''),
    REDIS_HOST: zod_1.z.string().default('localhost'),
    REDIS_PORT: zod_1.z.coerce.number().default(6379),
    NODE_ENV: zod_1.z.enum(['development', 'production', 'test']).default('development'),
    PORT: zod_1.z.coerce.number().default(4000),
    LOG_LEVEL: zod_1.z.string().default('info'),
    ALLOWED_ORIGINS: zod_1.z.string().default('http://localhost:5173'),
    SMTP_HOST: zod_1.z.string().default(''),
    SMTP_PORT: zod_1.z.coerce.number().default(587),
    SMTP_USER: zod_1.z.string().default(''),
    SMTP_PASS: zod_1.z.string().default(''),
    SMTP_FROM: zod_1.z.string().default('noreply@factuign.com'),
    IMAP_HOST: zod_1.z.string().default(''),
    IMAP_PORT: zod_1.z.string().default(''),
    IMAP_USER: zod_1.z.string().default(''),
    IMAP_PASS: zod_1.z.string().default(''),
    IMAP_SYNC: zod_1.z.string().default(''),
    APP_URL: zod_1.z.string().default('http://localhost:4000'),
    LICENSE_KEY: zod_1.z.string().default(''),
    LICENSE_PUBLIC_KEY: zod_1.z.string().default(''),
    CONTROL_PLANE_URL: zod_1.z.string().default('https://cp.factuign.com'),
    LICENSE_CHECK_INTERVAL_H: zod_1.z.coerce.number().default(24),
    LICENSE_GRACE_PERIOD_H: zod_1.z.coerce.number().default(72),
    OPENAI_API_KEY: zod_1.z.string().default(''),
    WHATSAPP_AGENT_MODEL: zod_1.z.string().default(''),
    MCP_API_KEY: zod_1.z.string().default(''),
    YCLOUD_WHATSAPP_NUMBER: zod_1.z.string().default(''),
    YCLOUD_PHONE_NUMBER_ID: zod_1.z.string().default(''),
    YCLOUD_WABA_ID: zod_1.z.string().default(''),
    GOOGLE_OAUTH_CLIENT_ID: zod_1.z.string().default(''),
    GOOGLE_OAUTH_CLIENT_SECRET: zod_1.z.string().default(''),
    GOOGLE_OAUTH_REDIRECT_URI: zod_1.z.string().default(''),
    LICENSE_PRIVATE_KEY: zod_1.z.string().default(''),
    SAAS_PROV_URL: zod_1.z.string().default(''),
    SAAS_PROV_SECRET: zod_1.z.string().default(''),
    SAAS_INSTANCE_DOMAIN: zod_1.z.string().default(''),
    SAAS_OWNER_TENANT_ID: zod_1.z.string().default(''),
    SAAS_FORM_ORIGINS: zod_1.z.string().default(''),
    SAAS_TERMS_URL: zod_1.z.string().default(''),
    SAAS_NOTIFY_EMAIL: zod_1.z.string().default(''),
    SAAS_TRIAL_DAYS: zod_1.z.string().default(''),
    SAAS_GRACE_DAYS: zod_1.z.string().default(''),
    SAAS_MAX_SIGNUPS_DAY: zod_1.z.string().default(''),
    SAAS_STRIPE_PRICE_ID: zod_1.z.string().default(''),
    SAAS_STRIPE_PRICE_YEAR_ID: zod_1.z.string().default(''),
    SAAS_SETUP_FEE: zod_1.z.string().default(''),
    SAAS_SETUP_FEE_YEARLY: zod_1.z.string().default(''),
    SAAS_STRIPE_WEBHOOK_SECRET: zod_1.z.string().default(''),
});
function validateEnv(config) {
    const result = exports.envSchema.safeParse(config);
    if (!result.success) {
        throw new Error(`Config validation error: ${result.error.message}`);
    }
    return result.data;
}
//# sourceMappingURL=env.validation.js.map