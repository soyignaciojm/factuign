"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var AdminConfigService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminConfigService = void 0;
const systeme_mcp_service_1 = require("../systeme/systeme-mcp.service");
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const axios_1 = __importDefault(require("axios"));
const fs_1 = require("fs");
const path_1 = require("path");
let AdminConfigService = AdminConfigService_1 = class AdminConfigService {
    config;
    client;
    systemeMcp;
    logger = new common_1.Logger(AdminConfigService_1.name);
    envPath = (0, path_1.join)(process.cwd(), '.env');
    pdfTemplatePath = (0, path_1.join)(process.cwd(), 'pdf-template.html');
    constructor(config, client, systemeMcp) {
        this.config = config;
        this.client = client;
        this.systemeMcp = systemeMcp;
    }
    async getIntegrationsStatus() {
        const g = (key, fallback = '') => process.env[key] || this.config.get(key) || fallback;
        return {
            stripe: {
                configured: !!g('STRIPE_SECRET_KEY'),
                key_preview: this.preview(g('STRIPE_SECRET_KEY')),
                publishable_key: g('STRIPE_PUBLISHABLE_KEY'),
                webhook_configured: !!g('STRIPE_WEBHOOK_SECRET'),
                webhook_key_preview: this.preview(g('STRIPE_WEBHOOK_SECRET')),
            },
            ycloud: {
                configured: !!g('YCLOUD_API_KEY'),
                key_preview: this.preview(g('YCLOUD_API_KEY')),
                phone_number: g('YCLOUD_PHONE_NUMBER_ID'),
            },
            systeme_io: {
                configured: !!g('SYSTEME_IO_MCP_KEY'),
                key_preview: this.preview(g('SYSTEME_IO_MCP_KEY')),
                lead_tag: process.env.SYSTEME_IO_LEAD_TAG ?? this.config.get('SYSTEME_IO_LEAD_TAG') ?? '',
            },
            smtp: {
                configured: !!g('SMTP_HOST'),
                host: g('SMTP_HOST'),
                port: g('SMTP_PORT', '587'),
                user: g('SMTP_USER'),
                from: g('SMTP_FROM'),
            },
            openai: {
                configured: !!g('OPENAI_API_KEY'),
                key_preview: this.preview(g('OPENAI_API_KEY')),
            },
            google_calendar: {
                configured: !!g('GOOGLE_OAUTH_CLIENT_ID') && !!g('GOOGLE_OAUTH_CLIENT_SECRET'),
                client_id: g('GOOGLE_OAUTH_CLIENT_ID'),
                redirect_uri: g('GOOGLE_OAUTH_REDIRECT_URI') || `${g('APP_URL', 'https://factuign.ignaciojm.cloud')}/v1/google-calendar/callback`,
            },
            redis: {
                host: g('REDIS_HOST', 'localhost'),
                port: g('REDIS_PORT', '6379'),
            },
        };
    }
    async updateEnvVars(vars) {
        if (!(0, fs_1.existsSync)(this.envPath)) {
            this.logger.warn('.env file not found, creating...');
            (0, fs_1.writeFileSync)(this.envPath, '');
        }
        let content = (0, fs_1.readFileSync)(this.envPath, 'utf8');
        for (const [key, value] of Object.entries(vars)) {
            if (!value)
                continue;
            const regex = new RegExp(`^${key}=.*$`, 'm');
            if (regex.test(content)) {
                content = content.replace(regex, `${key}=${value}`);
            }
            else {
                content += `\n${key}=${value}`;
            }
            process.env[key] = value;
        }
        (0, fs_1.writeFileSync)(this.envPath, content.trim() + '\n');
        this.logger.log(`Updated env vars: ${Object.keys(vars).join(', ')}`);
    }
    async saveStripeConfig(dto) {
        const vars = {};
        if (dto.secret_key)
            vars.STRIPE_SECRET_KEY = dto.secret_key;
        if (dto.publishable_key)
            vars.STRIPE_PUBLISHABLE_KEY = dto.publishable_key;
        if (dto.webhook_secret)
            vars.STRIPE_WEBHOOK_SECRET = dto.webhook_secret;
        await this.updateEnvVars(vars);
        return { ok: true, message: 'Stripe configurado correctamente' };
    }
    async saveYCloudConfig(dto) {
        const vars = {};
        if (dto.api_key)
            vars.YCLOUD_API_KEY = dto.api_key;
        if (dto.phone_number_id)
            vars.YCLOUD_PHONE_NUMBER_ID = dto.phone_number_id;
        await this.updateEnvVars(vars);
        return { ok: true, message: 'YCloud configurado correctamente' };
    }
    async saveSystemeConfig(dto) {
        const vars = {};
        if (dto.mcp_key)
            vars.SYSTEME_IO_MCP_KEY = String(dto.mcp_key).trim();
        if (dto.lead_tag !== undefined)
            vars.SYSTEME_IO_LEAD_TAG = String(dto.lead_tag).trim();
        await this.updateEnvVars(vars);
        return { ok: true, message: 'Systeme.io configurado correctamente' };
    }
    testSysteme(mcpKey) {
        return this.systemeMcp.test(mcpKey);
    }
    async saveSmtpConfig(dto) {
        const vars = {};
        if (dto.host)
            vars.SMTP_HOST = dto.host;
        if (dto.port)
            vars.SMTP_PORT = String(dto.port);
        if (dto.user)
            vars.SMTP_USER = dto.user;
        if (dto.pass)
            vars.SMTP_PASS = dto.pass;
        if (dto.from)
            vars.SMTP_FROM = dto.from;
        await this.updateEnvVars(vars);
        return { ok: true, message: 'SMTP configurado correctamente' };
    }
    async testStripe(secretKey) {
        const key = secretKey || process.env.STRIPE_SECRET_KEY || this.config.get('STRIPE_SECRET_KEY');
        if (!key)
            return { ok: false, error: 'No hay clave configurada' };
        try {
            await axios_1.default.get('https://api.stripe.com/v1/balance', {
                headers: { Authorization: `Bearer ${key}` }, timeout: 8000,
            });
            return { ok: true };
        }
        catch (e) {
            return { ok: false, error: e.response?.data?.error?.message ?? e.message };
        }
    }
    async testYCloud(apiKey) {
        const key = apiKey || process.env.YCLOUD_API_KEY || this.config.get('YCLOUD_API_KEY');
        if (!key)
            return { ok: false, error: 'No hay clave configurada' };
        try {
            const res = await axios_1.default.get('https://api.ycloud.com/v2/whatsapp/templates', {
                headers: { 'X-API-Key': key }, timeout: 8000,
            });
            const approved = (res.data?.items ?? []).filter((t) => t.status === 'APPROVED').length;
            return { ok: true, templates: approved };
        }
        catch (e) {
            return { ok: false, error: e.response?.data?.error?.message ?? e.message };
        }
    }
    async testSmtp(dto) {
        const g = (key) => process.env[key] || this.config.get(key) || '';
        const host = dto?.host || g('SMTP_HOST');
        const user = dto?.user || g('SMTP_USER');
        const pass = dto?.pass || g('SMTP_PASS');
        const port = +(String(dto?.port || g('SMTP_PORT') || 587));
        if (!host)
            return { ok: false, error: 'Host SMTP no configurado. Rellena los campos y guarda primero.' };
        if (!user)
            return { ok: false, error: 'Usuario SMTP vacío. Rellena los campos y guarda primero.' };
        if (!pass)
            return { ok: false, error: 'Contraseña SMTP vacía. Introduce la contraseña y pulsa Guardar antes de probar.' };
        const nodemailer = await import('nodemailer');
        try {
            const transporter = nodemailer.default.createTransport({
                host,
                port,
                secure: port === 465,
                auth: { user, pass },
                tls: { rejectUnauthorized: false },
            });
            await transporter.verify();
            return { ok: true };
        }
        catch (e) {
            return { ok: false, error: e.message };
        }
    }
    async saveOpenAIConfig(dto) {
        const vars = {};
        if (dto.api_key)
            vars.OPENAI_API_KEY = dto.api_key;
        await this.updateEnvVars(vars);
        return { ok: true, message: 'OpenAI configurado correctamente' };
    }
    async saveGoogleCalendarConfig(dto) {
        const vars = {};
        if (dto.client_id)
            vars.GOOGLE_OAUTH_CLIENT_ID = dto.client_id.trim();
        if (dto.client_secret)
            vars.GOOGLE_OAUTH_CLIENT_SECRET = dto.client_secret.trim();
        if (dto.redirect_uri)
            vars.GOOGLE_OAUTH_REDIRECT_URI = dto.redirect_uri.trim();
        await this.updateEnvVars(vars);
        return { ok: true, message: 'Credenciales de Google Calendar guardadas' };
    }
    getAIPromptConfig() {
        return {
            role: process.env.AI_REPORT_ROLE ?? this.config.get('AI_REPORT_ROLE') ?? '',
            instructions: process.env.AI_REPORT_INSTRUCTIONS ?? this.config.get('AI_REPORT_INSTRUCTIONS') ?? '',
        };
    }
    async saveAIPromptConfig(dto) {
        const vars = {};
        if (dto.role !== undefined)
            vars.AI_REPORT_ROLE = dto.role;
        if (dto.instructions !== undefined)
            vars.AI_REPORT_INSTRUCTIONS = dto.instructions;
        await this.updateEnvVars(vars);
        return { ok: true };
    }
    async testOpenAI(apiKey) {
        const key = apiKey || process.env.OPENAI_API_KEY || this.config.get('OPENAI_API_KEY');
        if (!key)
            return { ok: false, error: 'No hay clave configurada. Guarda la API key primero.' };
        try {
            const res = await axios_1.default.get('https://api.openai.com/v1/models', {
                headers: { Authorization: `Bearer ${key}` }, timeout: 8000,
            });
            const models = res.data?.data ?? [];
            const gpt4o = models.find((m) => m.id === 'gpt-4o');
            return { ok: true, model: gpt4o?.id ?? models[0]?.id };
        }
        catch (e) {
            return { ok: false, error: e.response?.data?.error?.message ?? e.message };
        }
    }
    getPdfTemplate() {
        if (!(0, fs_1.existsSync)(this.pdfTemplatePath))
            return null;
        return (0, fs_1.readFileSync)(this.pdfTemplatePath, 'utf8');
    }
    savePdfTemplate(html) {
        (0, fs_1.writeFileSync)(this.pdfTemplatePath, html, 'utf8');
        this.logger.log('PDF template saved');
    }
    get reportExamplePath() { return (0, path_1.join)(process.cwd(), 'report-example.txt'); }
    getReportExample() {
        if (!(0, fs_1.existsSync)(this.reportExamplePath))
            return null;
        return (0, fs_1.readFileSync)(this.reportExamplePath, 'utf8');
    }
    saveReportExample(content) {
        (0, fs_1.writeFileSync)(this.reportExamplePath, content, 'utf8');
        this.logger.log('Report example saved');
    }
    preview(key) {
        if (!key)
            return null;
        return key.slice(0, 8) + '•'.repeat(Math.min(8, key.length - 8));
    }
};
exports.AdminConfigService = AdminConfigService;
exports.AdminConfigService = AdminConfigService = AdminConfigService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [config_1.ConfigService,
        supabase_js_1.SupabaseClient,
        systeme_mcp_service_1.SystemeMcpService])
], AdminConfigService);
//# sourceMappingURL=admin-config.service.js.map