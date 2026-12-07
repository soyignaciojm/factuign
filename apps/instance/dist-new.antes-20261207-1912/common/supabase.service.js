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
exports.SupabaseService = void 0;
const common_1 = require("@nestjs/common");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../config/supabase.provider");
let SupabaseService = class SupabaseService {
    client;
    constructor(client) {
        this.client = client;
    }
    async paginate(table, tenantId, opts, select = '*', extraFilters) {
        const page = opts.page ?? 1;
        const limit = Math.min(opts.limit ?? 20, 100);
        const [sortField, sortDir] = (opts.sort ?? 'created_at:desc').split(':');
        const from = (page - 1) * limit;
        let q = this.client
            .from(table)
            .select(select, { count: 'exact' })
            .eq('tenant_id', tenantId)
            .order(sortField ?? 'created_at', { ascending: sortDir !== 'desc' });
        if (opts.search && opts.searchFields?.length) {
            q = q.or(opts.searchFields.map(f => `${f}.ilike.%${opts.search}%`).join(','));
        }
        if (extraFilters)
            q = extraFilters(q);
        const qFinal = q.range(from, from + limit - 1);
        const { data, error, count } = await qFinal;
        if (error)
            throw new common_1.BadRequestException(error.message);
        return { data: (data ?? []), total: count ?? 0, page, limit };
    }
    async findOne(table, id, tenantId, select = '*') {
        const { data, error } = await this.client
            .from(table).select(select).eq('id', id).eq('tenant_id', tenantId).single();
        if (error || !data)
            throw new common_1.NotFoundException(`${table} #${id} not found`);
        return data;
    }
    async create(table, body) {
        const { data, error } = await this.client.from(table).insert(body).select().single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        return data;
    }
    async update(table, id, tenantId, body) {
        const { data, error } = await this.client
            .from(table).update({ ...body, updated_at: new Date().toISOString() })
            .eq('id', id).eq('tenant_id', tenantId).select().single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        if (!data)
            throw new common_1.NotFoundException(`${table} #${id} not found`);
        return data;
    }
    async remove(table, id, tenantId) {
        const { error } = await this.client.from(table).delete()
            .eq('id', id).eq('tenant_id', tenantId);
        if (error)
            throw new common_1.BadRequestException(error.message);
    }
};
exports.SupabaseService = SupabaseService;
exports.SupabaseService = SupabaseService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient])
], SupabaseService);
//# sourceMappingURL=supabase.service.js.map