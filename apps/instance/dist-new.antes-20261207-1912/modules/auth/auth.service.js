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
var AuthService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const notifications_service_1 = require("../notifications/notifications.service");
let AuthService = AuthService_1 = class AuthService {
    config;
    supabaseAdmin;
    notifications;
    logger = new common_1.Logger(AuthService_1.name);
    constructor(config, supabaseAdmin, notifications) {
        this.config = config;
        this.supabaseAdmin = supabaseAdmin;
        this.notifications = notifications;
    }
    async login(dto) {
        const supabase = (0, supabase_js_1.createClient)(this.config.get('SUPABASE_URL'), this.config.get('SUPABASE_ANON_KEY'));
        const { data, error } = await supabase.auth.signInWithPassword({
            email: dto.email,
            password: dto.password,
        });
        if (error)
            throw new common_1.UnauthorizedException(error.message);
        return {
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
            expires_in: data.session.expires_in,
            user: {
                id: data.user.id,
                email: data.user.email,
                role: data.user.user_metadata?.role ?? 'user',
            },
        };
    }
    async refresh(refreshToken) {
        const supabase = (0, supabase_js_1.createClient)(this.config.get('SUPABASE_URL'), this.config.get('SUPABASE_ANON_KEY'));
        const { data, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
        if (error)
            throw new common_1.UnauthorizedException('Invalid refresh token');
        return {
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
        };
    }
    async forgotPassword(email) {
        try {
            const appUrl = process.env.APP_URL || this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');
            const { data, error } = await this.supabaseAdmin.auth.admin.generateLink({
                type: 'recovery',
                email,
                options: { redirectTo: `${appUrl}/reset-password` },
            });
            if (error || !data?.properties?.action_link) {
                this.logger.warn(`forgotPassword: no se pudo generar enlace para ${email}: ${error?.message}`);
                return { ok: true };
            }
            await this.notifications.sendPasswordResetEmail(email, data.properties.action_link);
        }
        catch (err) {
            this.logger.error(`forgotPassword error: ${err.message}`);
        }
        return { ok: true };
    }
    async getMe(token) {
        const supabase = (0, supabase_js_1.createClient)(this.config.get('SUPABASE_URL'), this.config.get('SUPABASE_ANON_KEY'));
        const { data: { user }, error } = await supabase.auth.getUser(token);
        if (error || !user)
            throw new common_1.UnauthorizedException();
        return { id: user.id, email: user.email, role: user.user_metadata?.role ?? 'user' };
    }
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = AuthService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [config_1.ConfigService,
        supabase_js_1.SupabaseClient,
        notifications_service_1.NotificationsService])
], AuthService);
//# sourceMappingURL=auth.service.js.map