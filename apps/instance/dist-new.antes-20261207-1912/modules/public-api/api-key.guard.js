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
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiKeyGuard = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const api_keys_util_1 = require("../api-keys/api-keys.util");
const scopes_decorator_1 = require("./scopes.decorator");
let ApiKeyGuard = class ApiKeyGuard {
    sb;
    reflector;
    constructor(sb, reflector) {
        this.sb = sb;
        this.reflector = reflector;
    }
    async canActivate(context) {
        const req = context.switchToHttp().getRequest();
        const authHeader = req.headers.authorization;
        const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined;
        if (!token)
            throw new common_1.UnauthorizedException('missing API key');
        const hash = (0, api_keys_util_1.hashApiKey)(token);
        const { data: key } = await this.sb.from('api_keys').select('*').eq('key_hash', hash).maybeSingle();
        if (!key || key.revoked_at || (key.expires_at && new Date(key.expires_at) < new Date())) {
            throw new common_1.UnauthorizedException('invalid or revoked API key');
        }
        const requiredScope = this.reflector.getAllAndOverride(scopes_decorator_1.SCOPES_KEY, [context.getHandler(), context.getClass()]);
        if (requiredScope && !(key.scopes ?? []).includes(requiredScope)) {
            throw new common_1.ForbiddenException(`missing scope: ${requiredScope}`);
        }
        this.sb.from('api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', key.id)
            .then(() => { }, () => { });
        req.apiKey = { tenantId: key.tenant_id, keyId: key.id, scopes: key.scopes ?? [] };
        return true;
    }
};
exports.ApiKeyGuard = ApiKeyGuard;
exports.ApiKeyGuard = ApiKeyGuard = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient,
        core_1.Reflector])
], ApiKeyGuard);
//# sourceMappingURL=api-key.guard.js.map