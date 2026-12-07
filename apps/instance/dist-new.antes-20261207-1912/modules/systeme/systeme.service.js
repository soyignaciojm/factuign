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
var SystemeService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.SystemeService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const crypto_1 = require("crypto");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const crypto_2 = require("crypto");
let SystemeService = SystemeService_1 = class SystemeService {
    config;
    client;
    logger = new common_1.Logger(SystemeService_1.name);
    constructor(config, client) {
        this.config = config;
        this.client = client;
    }
    verifySignature(rawBody, signature) {
        const secret = this.config.get('SYSTEME_IO_WEBHOOK_SECRET');
        if (!secret)
            return true;
        try {
            const expected = (0, crypto_1.createHmac)('sha256', secret).update(rawBody).digest('hex');
            return (0, crypto_1.timingSafeEqual)(Buffer.from(expected), Buffer.from(signature));
        }
        catch {
            return false;
        }
    }
    async handleNewLead(tenantId, payload) {
        const lead = payload.lead ?? payload.contact ?? payload;
        const email = lead.email;
        if (!email || !tenantId) {
            this.logger.warn(`Systeme.io webhook: missing email or tenantId`);
            return;
        }
        const { data: existing } = await this.client
            .from('clients').select('id').eq('tenant_id', tenantId).eq('email', email).maybeSingle();
        let clientId;
        if (existing) {
            clientId = existing.id;
            this.logger.log(`Systeme.io: lead duplicado, cliente existente ${clientId}`);
        }
        else {
            const { data: newClient, error } = await this.client.from('clients').insert({
                tenant_id: tenantId,
                name: lead.name ?? lead.first_name ?? email,
                email,
                phone_whatsapp: lead.phone ?? lead.phone_number ?? null,
                company: lead.company ?? lead.custom_fields?.empresa ?? null,
                source: 'systeme_io',
                systeme_io_id: String(lead.id ?? ''),
            }).select('id').single();
            if (error) {
                this.logger.error(`Systeme.io: error creando cliente — ${error.message}`);
                return;
            }
            clientId = newClient.id;
            this.logger.log(`Systeme.io: cliente creado ${clientId} (${email})`);
        }
        const projectName = `${lead.name ?? email} — ${lead.product ?? lead.funnel ?? 'Systeme.io'}`;
        const { error: projErr } = await this.client.from('projects').insert({
            tenant_id: tenantId,
            client_id: clientId,
            name: projectName,
            status: 'draft',
            source: 'systeme_io',
            systeme_io_lead_id: String(lead.id ?? ''),
            sections: [{ id: (0, crypto_2.randomUUID)(), name: 'Propuesta inicial', amount: 0, status: 'pending' }],
        });
        if (projErr)
            this.logger.error(`Systeme.io: error creando proyecto — ${projErr.message}`);
        else
            this.logger.log(`Systeme.io: proyecto creado para ${email}`);
        await this.client.from('webhook_log').insert({
            tenant_id: tenantId,
            source: 'systeme_io',
            webhook_type: payload.event ?? 'new_lead',
            payload: payload,
            is_valid_sig: true,
            status: 'success',
            processed_at: new Date().toISOString(),
        });
    }
};
exports.SystemeService = SystemeService;
exports.SystemeService = SystemeService = SystemeService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [config_1.ConfigService,
        supabase_js_1.SupabaseClient])
], SystemeService);
//# sourceMappingURL=systeme.service.js.map