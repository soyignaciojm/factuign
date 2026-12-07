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
var WhatsappService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.WhatsappService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const supabase_service_1 = require("../../common/supabase.service");
const pdf_service_1 = require("../pdf/pdf.service");
const ycloud_provider_service_1 = require("./ycloud-provider.service");
let WhatsappService = WhatsappService_1 = class WhatsappService {
    config;
    sb;
    pdf;
    ycloud;
    client;
    logger = new common_1.Logger(WhatsappService_1.name);
    constructor(config, sb, pdf, ycloud, client) {
        this.config = config;
        this.sb = sb;
        this.pdf = pdf;
        this.ycloud = ycloud;
        this.client = client;
    }
    async sendInvoice(tenantId, dto) {
        const invoice = await this.sb.findOne('invoices', dto.invoice_id, tenantId, '*, client:clients(*)');
        const { data: tenant } = await this.client.from('tenants').select('*').eq('id', tenantId).single();
        const phone = dto.phone ?? invoice.client?.phone_whatsapp;
        if (!phone)
            throw new common_1.BadRequestException('El cliente no tiene número de WhatsApp. Añádelo primero.');
        if (!invoice.pdf_url) {
            await this.pdf.generateAndStore(invoice, tenant);
            const { data: updated } = await this.client.from('invoices')
                .select('pdf_url').eq('id', dto.invoice_id).single();
            invoice.pdf_url = updated?.pdf_url;
        }
        const from = process.env.YCLOUD_PHONE_NUMBER_ID || this.config.get('YCLOUD_PHONE_NUMBER_ID') || tenant?.phone || '';
        let messageId;
        if (dto.template_name) {
            messageId = await this.sendTemplate(phone, from, dto.template_name, invoice, tenant);
        }
        else {
            const text = dto.message
                ?? `Hola ${invoice.client?.name ?? ''}! Te adjuntamos tu ${invoice.type === 'invoice' ? 'factura' : 'presupuesto'} ${invoice.invoice_number} por importe de ${this.fmt(invoice.total, invoice.currency)}.${invoice.stripe_payment_link ? `\n\nPuedes pagar aquí: ${invoice.stripe_payment_link}` : ''}`;
            messageId = await this.ycloud.sendText(phone, text, from);
        }
        await this.client.from('invoices').update({
            ycloud_message_id: messageId,
            ycloud_status: 'sent',
            sent_at: new Date().toISOString(),
            status: invoice.status === 'draft' ? 'sent' : invoice.status,
            updated_at: new Date().toISOString(),
        }).eq('id', dto.invoice_id);
        this.logger.log(`WhatsApp sent: invoice ${invoice.invoice_number} → ${phone} (msg: ${messageId})`);
        return { success: true, message_id: messageId, phone };
    }
    async sendTemplate(phone, from, templateName, invoice, tenant) {
        const params = [
            invoice.client?.name ?? '',
            invoice.invoice_number,
            this.fmt(invoice.total, invoice.currency),
            invoice.stripe_payment_link ?? tenant?.email ?? '',
        ];
        return this.ycloud.sendTemplate(phone, templateName, params, 'es_ES', from);
    }
    async listTemplates() {
        return this.ycloud.listApprovedTemplates();
    }
    async handleStatusCallback(payload) {
        const msgId = payload.whatsappMessage?.id ?? payload.id;
        if (!msgId)
            return;
        const status = payload.whatsappMessage?.status ?? payload.status;
        const statusMap = {
            sent: 'sent', delivered: 'delivered', read: 'read', failed: 'failed',
        };
        const ycloudStatus = statusMap[status] ?? 'sent';
        await this.client.from('invoices').update({ ycloud_status: ycloudStatus })
            .eq('ycloud_message_id', msgId);
    }
    fmt(n, currency = 'EUR') {
        return new Intl.NumberFormat('es-ES', { style: 'currency', currency }).format(n ?? 0);
    }
};
exports.WhatsappService = WhatsappService;
exports.WhatsappService = WhatsappService = WhatsappService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(4, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [config_1.ConfigService,
        supabase_service_1.SupabaseService,
        pdf_service_1.PdfService,
        ycloud_provider_service_1.YCloudProviderService,
        supabase_js_1.SupabaseClient])
], WhatsappService);
//# sourceMappingURL=whatsapp.service.js.map