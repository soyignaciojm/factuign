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
exports.CompanyService = void 0;
const common_1 = require("@nestjs/common");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
let CompanyService = class CompanyService {
    sb;
    constructor(sb) {
        this.sb = sb;
    }
    async get(tenantId) {
        const { data, error } = await this.sb.from('tenants').select('*').eq('id', tenantId).single();
        if (error || !data)
            throw new common_1.NotFoundException('Tenant not found');
        return data;
    }
    async update(tenantId, dto) {
        const { data, error } = await this.sb.from('tenants')
            .update({ ...dto, updated_at: new Date().toISOString() })
            .eq('id', tenantId).select().single();
        if (error || !data)
            throw new common_1.NotFoundException('Tenant not found');
        return data;
    }
    async getSequences(tenantId) {
        const year = new Date().getFullYear();
        const { data } = await this.sb.from('invoice_sequences')
            .select('type, last_number')
            .eq('tenant_id', tenantId)
            .eq('year', year);
        const map = {};
        for (const row of data ?? [])
            map[row.type] = row.last_number;
        const rectPrefix = process.env.CREDIT_NOTE_PREFIX || 'R';
        const { count: rectCount } = await this.sb
            .from('invoices')
            .select('id', { count: 'exact', head: true })
            .eq('tenant_id', tenantId)
            .like('invoice_number', `${rectPrefix}-${year}-%`);
        return {
            year,
            invoice_next: (map['invoice'] ?? 0) + 1,
            quote_next: (map['quote'] ?? 0) + 1,
            credit_note_next: (rectCount ?? 0) + 1,
            credit_note_prefix: rectPrefix,
        };
    }
    async setSequences(tenantId, dto) {
        const year = new Date().getFullYear();
        if (dto.invoice_next !== undefined) {
            const last = Math.max(0, dto.invoice_next - 1);
            await this.sb.from('invoice_sequences').upsert({ tenant_id: tenantId, type: 'invoice', year, last_number: last }, { onConflict: 'tenant_id,type,year' });
        }
        if (dto.quote_next !== undefined) {
            const last = Math.max(0, dto.quote_next - 1);
            await this.sb.from('invoice_sequences').upsert({ tenant_id: tenantId, type: 'quote', year, last_number: last }, { onConflict: 'tenant_id,type,year' });
        }
        return this.getSequences(tenantId);
    }
};
exports.CompanyService = CompanyService;
exports.CompanyService = CompanyService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient])
], CompanyService);
//# sourceMappingURL=company.service.js.map