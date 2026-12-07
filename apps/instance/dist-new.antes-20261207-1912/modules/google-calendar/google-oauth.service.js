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
var GoogleOAuthService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.GoogleOAuthService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const supabase_js_1 = require("@supabase/supabase-js");
const googleapis_1 = require("googleapis");
const supabase_provider_1 = require("../../config/supabase.provider");
let GoogleOAuthService = class GoogleOAuthService {
    static { GoogleOAuthService_1 = this; }
    config;
    sb;
    logger = new common_1.Logger(GoogleOAuthService_1.name);
    static SCOPES = [
        'https://www.googleapis.com/auth/calendar.events',
        'https://www.googleapis.com/auth/calendar.readonly',
        'https://www.googleapis.com/auth/userinfo.email',
    ];
    constructor(config, sb) {
        this.config = config;
        this.sb = sb;
    }
    env(key, fallback = '') {
        return process.env[key] || this.config.get(key) || fallback;
    }
    get redirectUri() {
        return this.env('GOOGLE_OAUTH_REDIRECT_URI')
            || `${this.env('APP_URL', 'https://factuign.ignaciojm.cloud')}/v1/google-calendar/callback`;
    }
    baseClient() {
        const clientId = this.env('GOOGLE_OAUTH_CLIENT_ID');
        const clientSecret = this.env('GOOGLE_OAUTH_CLIENT_SECRET');
        if (!clientId || !clientSecret) {
            throw new common_1.BadRequestException('Google Calendar no configurado. Añade el Client ID y Secret en Ajustes → Agenda.');
        }
        return new googleapis_1.google.auth.OAuth2(clientId, clientSecret, this.redirectUri);
    }
    getAuthUrl(tenantId) {
        return this.baseClient().generateAuthUrl({
            access_type: 'offline',
            prompt: 'consent',
            scope: GoogleOAuthService_1.SCOPES,
            state: tenantId,
        });
    }
    async handleCallback(code, tenantId) {
        const client = this.baseClient();
        const { tokens } = await client.getToken(code);
        if (!tokens.refresh_token) {
            throw new common_1.BadRequestException('Google no devolvió refresh_token. Revoca el acceso en tu cuenta de Google y reconecta.');
        }
        client.setCredentials(tokens);
        let email;
        try {
            const oauth2 = googleapis_1.google.oauth2({ version: 'v2', auth: client });
            const me = await oauth2.userinfo.get();
            email = me.data.email ?? undefined;
        }
        catch { }
        await this.sb.from('tenants').update({
            google_calendar_refresh_token: tokens.refresh_token,
            google_calendar_email: email ?? null,
        }).eq('id', tenantId);
        this.logger.log(`Google Calendar conectado para tenant ${tenantId} (${email ?? 'sin email'})`);
    }
    async getClient(tenantId) {
        const { data } = await this.sb.from('tenants')
            .select('google_calendar_refresh_token').eq('id', tenantId).single();
        const refreshToken = data?.google_calendar_refresh_token;
        if (!refreshToken)
            return null;
        const client = this.baseClient();
        client.setCredentials({ refresh_token: refreshToken });
        return client;
    }
    async disconnect(tenantId) {
        await this.sb.from('tenants').update({
            google_calendar_refresh_token: null,
            google_calendar_email: null,
        }).eq('id', tenantId);
    }
    async getStatus(tenantId) {
        const { data } = await this.sb.from('tenants')
            .select('google_calendar_email, google_calendar_refresh_token').eq('id', tenantId).single();
        const configured = !!this.env('GOOGLE_OAUTH_CLIENT_ID') && !!this.env('GOOGLE_OAUTH_CLIENT_SECRET');
        return {
            credentials_configured: configured,
            connected: !!data?.google_calendar_refresh_token,
            email: data?.google_calendar_email ?? null,
            redirect_uri: this.redirectUri,
        };
    }
};
exports.GoogleOAuthService = GoogleOAuthService;
exports.GoogleOAuthService = GoogleOAuthService = GoogleOAuthService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [config_1.ConfigService,
        supabase_js_1.SupabaseClient])
], GoogleOAuthService);
//# sourceMappingURL=google-oauth.service.js.map