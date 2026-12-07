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
exports.CrmTagsService = void 0;
const common_1 = require("@nestjs/common");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
let CrmTagsService = class CrmTagsService {
    sb;
    constructor(sb) {
        this.sb = sb;
    }
    async list(tenantId) {
        const { data, error } = await this.sb
            .from('crm_tags').select('*').eq('tenant_id', tenantId).order('name');
        if (error)
            throw new common_1.BadRequestException(error.message);
        return data ?? [];
    }
    async create(tenantId, dto) {
        const { data, error } = await this.sb
            .from('crm_tags').insert({ tenant_id: tenantId, name: dto.name, color: dto.color ?? '#6366f1' })
            .select().single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        return data;
    }
    async remove(tenantId, id) {
        const { error } = await this.sb.from('crm_tags').delete().eq('id', id).eq('tenant_id', tenantId);
        if (error)
            throw new common_1.BadRequestException(error.message);
    }
    async setClientTags(tenantId, clientId, tagIds) {
        const { data: client } = await this.sb
            .from('clients').select('id').eq('id', clientId).eq('tenant_id', tenantId).single();
        if (!client)
            throw new common_1.NotFoundException(`client #${clientId} not found`);
        await this.sb.from('crm_client_tags').delete().eq('client_id', clientId);
        if (tagIds.length > 0) {
            const { error } = await this.sb
                .from('crm_client_tags').insert(tagIds.map(tag_id => ({ client_id: clientId, tag_id })));
            if (error)
                throw new common_1.BadRequestException(error.message);
        }
        return this.getClientTags(clientId);
    }
    async getClientTags(clientId) {
        const { data, error } = await this.sb
            .from('crm_client_tags').select('tag:crm_tags(*)').eq('client_id', clientId);
        if (error)
            throw new common_1.BadRequestException(error.message);
        return (data ?? []).map((row) => row.tag);
    }
};
exports.CrmTagsService = CrmTagsService;
exports.CrmTagsService = CrmTagsService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient])
], CrmTagsService);
//# sourceMappingURL=crm-tags.service.js.map