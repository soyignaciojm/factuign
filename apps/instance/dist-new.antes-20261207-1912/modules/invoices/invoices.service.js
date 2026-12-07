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
var InvoicesService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.InvoicesService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const supabase_service_1 = require("../../common/supabase.service");
const notifications_service_1 = require("../notifications/notifications.service");
const crypto_1 = require("crypto");
let InvoicesService = InvoicesService_1 = class InvoicesService {
    sb;
    client;
    config;
    notifications;
    logger = new common_1.Logger(InvoicesService_1.name);
    constructor(sb, client, config, notifications) {
        this.sb = sb;
        this.client = client;
        this.config = config;
        this.notifications = notifications;
    }
    async createStripePaymentLink(invoice, currency, tenantId) {
        const secretKey = this.config.get('STRIPE_SECRET_KEY');
        if (!secretKey)
            return null;
        try {
            const Stripe = (await import('stripe')).default;
            const stripe = new Stripe(secretKey);
            const totalCents = Math.round(invoice.total * 100);
            if (totalCents <= 0)
                return null;
            const price = await stripe.prices.create({
                currency: currency.toLowerCase(),
                unit_amount: totalCents,
                product_data: { name: invoice.invoice_number },
            });
            const link = await stripe.paymentLinks.create({
                line_items: [{ price: price.id, quantity: 1 }],
                metadata: { invoice_id: invoice.id ?? '', tenant_id: tenantId },
            });
            this.logger.log(`Stripe payment link created for ${invoice.invoice_number}: ${link.url}`);
            return link.url;
        }
        catch (err) {
            this.logger.warn(`Could not create Stripe payment link: ${err.message}`);
            return null;
        }
    }
    calcTotals(items, taxRate, discount) {
        const subtotal = items.reduce((a, i) => a + i.quantity * i.unit_price, 0);
        const tax_amount = subtotal * (taxRate / 100);
        const raw = subtotal + tax_amount - discount;
        const total = subtotal >= 0 ? Math.max(0, raw) : raw;
        return { subtotal: +subtotal.toFixed(2), tax_amount: +tax_amount.toFixed(2), total: +total.toFixed(2) };
    }
    async nextNumber(tenantId, type) {
        const year = new Date().getFullYear();
        const { data, error } = await this.client.rpc('next_invoice_number', {
            p_tenant_id: tenantId, p_type: type, p_year: year,
        });
        if (error)
            throw new common_1.BadRequestException('Could not generate invoice number');
        const { data: tenant } = await this.client.from('tenants')
            .select('invoice_prefix,quote_prefix').eq('id', tenantId).single();
        const prefix = type === 'invoice' ? (tenant?.invoice_prefix ?? 'FAC') : (tenant?.quote_prefix ?? 'PRE');
        return `${prefix}-${year}-${String(data).padStart(4, '0')}`;
    }
    list(tenantId, q) {
        return this.sb.paginate('invoices', tenantId, { ...q, searchFields: ['invoice_number'] }, '*, client:clients(id,name,email), project:projects(id,name)', (query) => {
            if (q.status)
                query = query.eq('status', q.status);
            if (q.type)
                query = query.eq('type', q.type);
            if (q.client_id)
                query = query.eq('client_id', q.client_id);
            if (q.project_id)
                query = query.eq('project_id', q.project_id);
            return query;
        });
    }
    get(tenantId, id) {
        return this.sb.findOne('invoices', id, tenantId, '*, client:clients(*), project:projects(*)');
    }
    async create(tenantId, dto, opts = {}) {
        const taxRate = dto.tax_rate ?? 0;
        const discount = dto.discount_amount ?? 0;
        const currency = dto.currency ?? 'EUR';
        const items = dto.items.map(i => ({ ...i, id: i.id ?? (0, crypto_1.randomUUID)(), subtotal: +(i.quantity * i.unit_price).toFixed(2) }));
        const totals = this.calcTotals(items, taxRate, discount);
        const invoice_number = await this.nextNumber(tenantId, dto.type);
        const invoice = await this.sb.create('invoices', {
            ...dto, items, ...totals, invoice_number,
            tax_rate: taxRate, discount_amount: discount,
            tenant_id: tenantId, status: 'draft',
        });
        if (dto.type === 'invoice' && !opts.skipPaymentLink) {
            const payment_link = await this.createStripePaymentLink({ ...invoice, invoice_number }, currency, tenantId);
            if (payment_link) {
                await this.client.from('invoices').update({ payment_link }).eq('id', invoice.id);
                return { ...invoice, payment_link };
            }
        }
        return invoice;
    }
    async update(tenantId, id, dto) {
        const existing = await this.sb.findOne('invoices', id, tenantId);
        if (existing.status !== 'draft') {
            throw new common_1.BadRequestException('El documento no puede modificarse una vez emitido');
        }
        const payload = { ...dto };
        if (!payload.payment_link)
            delete payload.payment_link;
        if (payload.due_date === '')
            delete payload.due_date;
        if (payload.project_id === '')
            delete payload.project_id;
        if (payload.template_id === '')
            delete payload.template_id;
        let newTotal = existing.total;
        if (dto.items) {
            const items = dto.items.map(i => ({ ...i, id: i.id ?? (0, crypto_1.randomUUID)(), subtotal: +(i.quantity * i.unit_price).toFixed(2) }));
            const taxRate = dto.tax_rate ?? 0;
            const discount = dto.discount_amount ?? 0;
            const totals = this.calcTotals(items, taxRate, discount);
            newTotal = totals.total;
            Object.assign(payload, { items, ...totals });
        }
        const updated = await this.sb.update('invoices', id, tenantId, payload);
        if (existing.type === 'invoice') {
            const totalChanged = newTotal !== existing.total;
            const noLink = !existing.payment_link;
            if (totalChanged || noLink) {
                const currency = dto.currency ?? existing.currency ?? 'EUR';
                const link = await this.createStripePaymentLink({ ...existing, ...payload, total: newTotal }, currency, tenantId);
                if (link) {
                    await this.client.from('invoices').update({ payment_link: link }).eq('id', id);
                    return { ...updated, payment_link: link };
                }
            }
        }
        return updated;
    }
    async updateStatus(tenantId, id, dto) {
        const extra = {};
        if (dto.status === 'paid')
            extra.paid_at = new Date().toISOString();
        if (dto.status === 'sent') {
            extra.sent_at = new Date().toISOString();
            const invoice = await this.client
                .from('invoices')
                .select('*, client:clients(id, name, email)')
                .eq('id', id).eq('tenant_id', tenantId)
                .single()
                .then(r => r.data);
            if (invoice?.type === 'invoice' && !invoice.payment_link && (invoice.total ?? 0) > 0) {
                const link = await this.createStripePaymentLink(invoice, invoice.currency ?? 'EUR', tenantId);
                if (link)
                    extra.payment_link = link;
            }
            await this.sb.update('invoices', id, tenantId, { status: dto.status, ...extra });
            const clientEmail = invoice?.client?.email;
            if (clientEmail && invoice) {
                const { data: tenant } = await this.client
                    .from('tenants').select('name, primary_color').eq('id', tenantId).single();
                const appUrl = this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');
                const { data: pdfRow } = await this.client
                    .from('invoices').select('pdf_url').eq('id', id).single();
                if (invoice.type === 'quote') {
                    const portalLink = `${appUrl}/portal/c/${invoice.client?.id}/quote/${id}`;
                    await this.notifications.sendQuoteEmail({
                        to: clientEmail,
                        clientName: invoice.client?.name ?? '',
                        quoteNumber: invoice.invoice_number,
                        total: invoice.total,
                        currency: invoice.currency ?? 'EUR',
                        portalLink,
                        pdfUrl: pdfRow?.pdf_url ?? undefined,
                        companyName: tenant?.name ?? '',
                        primaryColor: tenant?.primary_color ?? '#6366f1',
                    });
                }
                else {
                    const portalLink = `${appUrl}/portal/c/${invoice.client?.id}/invoice/${id}`;
                    await this.notifications.sendInvoiceEmail({
                        to: clientEmail,
                        clientName: invoice.client?.name ?? '',
                        invoiceNumber: invoice.invoice_number,
                        total: invoice.total,
                        currency: invoice.currency ?? 'EUR',
                        portalLink,
                        pdfUrl: pdfRow?.pdf_url ?? undefined,
                        type: invoice.type,
                        companyName: tenant?.name ?? '',
                        primaryColor: tenant?.primary_color ?? '#6366f1',
                    });
                }
                this.logger.log(`Email enviado a ${clientEmail} para ${invoice.invoice_number} (${invoice.type})`);
            }
            return invoice;
        }
        return this.sb.update('invoices', id, tenantId, { status: dto.status, ...extra });
    }
    async convertToInvoice(tenantId, quoteId) {
        const quote = await this.get(tenantId, quoteId);
        if (quote.type !== 'quote')
            throw new common_1.BadRequestException('Only quotes can be converted');
        const invoice_number = await this.nextNumber(tenantId, 'invoice');
        const { client, project, id, created_at, updated_at, pdf_url, pdf_storage_path, stripe_payment_intent_id, ycloud_message_id, ...fields } = quote;
        const invoice = await this.sb.create('invoices', {
            ...fields, invoice_number, type: 'invoice',
            status: 'draft', converted_from_id: quoteId,
            tenant_id: tenantId, pdf_url: null, stripe_payment_intent_id: null, ycloud_message_id: null,
        });
        await this.client.from('invoices').update({ status: 'converted' }).eq('id', quoteId).eq('tenant_id', tenantId);
        const payment_link = await this.createStripePaymentLink(invoice, invoice.currency ?? 'EUR', tenantId);
        if (payment_link) {
            await this.client.from('invoices').update({ payment_link }).eq('id', invoice.id);
            return { ...invoice, payment_link };
        }
        return invoice;
    }
    async createCreditNote(tenantId, originalId) {
        const original = await this.client
            .from('invoices')
            .select('*, client:clients(id, name, email)')
            .eq('id', originalId).eq('tenant_id', tenantId)
            .single()
            .then(r => r.data);
        if (!original)
            throw new common_1.BadRequestException('Factura no encontrada');
        if (original.type !== 'invoice')
            throw new common_1.BadRequestException('Solo se puede rectificar una factura, no un presupuesto');
        if (['draft', 'cancelled', 'converted'].includes(original.status)) {
            throw new common_1.BadRequestException(`No se puede rectificar una factura en estado "${original.status}"`);
        }
        const year = new Date().getFullYear();
        const { data: tenant } = await this.client
            .from('tenants').select('currency, credit_note_prefix').eq('id', tenantId).single();
        const rectPrefix = process.env.CREDIT_NOTE_PREFIX
            || this.config.get('CREDIT_NOTE_PREFIX')
            || tenant?.credit_note_prefix
            || 'R';
        const { count } = await this.client
            .from('invoices')
            .select('id', { count: 'exact', head: true })
            .eq('tenant_id', tenantId)
            .like('invoice_number', `${rectPrefix}-${year}-%`);
        const nextNum = (count ?? 0) + 1;
        const rectNumber = `${rectPrefix}-${year}-${String(nextNum).padStart(4, '0')}`;
        const creditItems = (original.items ?? []).map((item) => ({
            ...item,
            unit_price: -(Math.abs(item.unit_price)),
            subtotal: -(Math.abs(item.subtotal ?? item.quantity * item.unit_price)),
        }));
        const subtotal = +(creditItems.reduce((a, i) => a + i.subtotal, 0)).toFixed(2);
        const tax_amount = +(subtotal * ((original.tax_rate ?? 0) / 100)).toFixed(2);
        const total = +(subtotal + tax_amount - (original.discount_amount ?? 0)).toFixed(2);
        const notes = `FACTURA RECTIFICATIVA\nFactura original rectificada: ${original.invoice_number}\nMotivo: Anulación de la factura original.`;
        const { data: creditNote, error } = await this.client.from('invoices').insert({
            tenant_id: tenantId,
            client_id: original.client_id,
            type: 'invoice',
            status: 'draft',
            invoice_number: rectNumber,
            items: creditItems,
            subtotal,
            tax_rate: original.tax_rate ?? 0,
            tax_amount,
            discount_amount: original.discount_amount ?? 0,
            total,
            currency: original.currency ?? tenant?.currency ?? 'EUR',
            notes,
            converted_from_id: originalId,
        }).select().single();
        if (error)
            throw new common_1.BadRequestException('Error creando la factura rectificativa: ' + error.message);
        await this.client.from('invoices')
            .update({ status: 'refunded', updated_at: new Date().toISOString() })
            .eq('id', originalId).eq('tenant_id', tenantId);
        this.logger.log(`Factura rectificativa ${rectNumber} creada para ${original.invoice_number}`);
        return creditNote;
    }
    remove(tenantId, id) { return this.sb.remove('invoices', id, tenantId); }
    async generatePdf(tenantId, id, pdfService) {
        const invoice = await this.get(tenantId, id);
        const { data: tenant } = await this.client.from('tenants').select('*').eq('id', tenantId).single();
        return pdfService.generateAndStore(invoice, tenant);
    }
};
exports.InvoicesService = InvoicesService;
exports.InvoicesService = InvoicesService = InvoicesService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService,
        supabase_js_1.SupabaseClient,
        config_1.ConfigService,
        notifications_service_1.NotificationsService])
], InvoicesService);
//# sourceMappingURL=invoices.service.js.map