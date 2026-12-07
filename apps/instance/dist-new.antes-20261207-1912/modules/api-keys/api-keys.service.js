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
exports.ApiKeysService = void 0;
const common_1 = require("@nestjs/common");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const api_keys_util_1 = require("./api-keys.util");
let ApiKeysService = class ApiKeysService {
    sb;
    constructor(sb) {
        this.sb = sb;
    }
    async list(tenantId) {
        const { data, error } = await this.sb.from('api_keys')
            .select('id, name, key_prefix, scopes, last_used_at, expires_at, revoked_at, created_at')
            .eq('tenant_id', tenantId).order('created_at', { ascending: false });
        if (error)
            throw new common_1.BadRequestException(error.message);
        return data ?? [];
    }
    async create(tenantId, name, scopes) {
        const { plaintext, hash, prefix } = (0, api_keys_util_1.generateApiKey)();
        const { data, error } = await this.sb.from('api_keys').insert({
            tenant_id: tenantId, name, key_prefix: prefix, key_hash: hash, scopes: (0, api_keys_util_1.normalizeScopes)(scopes),
        }).select('id, name, key_prefix, scopes, created_at').single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        return { ...data, plaintext };
    }
    async revoke(tenantId, id) {
        const { data, error } = await this.sb.from('api_keys')
            .update({ revoked_at: new Date().toISOString() }).eq('id', id).eq('tenant_id', tenantId).select().single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        if (!data)
            throw new common_1.NotFoundException(`api key #${id} not found`);
        return { ok: true };
    }
};
exports.ApiKeysService = ApiKeysService;
exports.ApiKeysService = ApiKeysService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient])
], ApiKeysService);
//# sourceMappingURL=api-keys.service.js.map