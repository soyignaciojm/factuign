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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var PortalService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.PortalService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const supabase_js_1 = require("@supabase/supabase-js");
const stripe_1 = __importDefault(require("stripe"));
const supabase_provider_1 = require("../../config/supabase.provider");
const pdf_service_1 = require("../pdf/pdf.service");
const report_pdf_service_1 = require("../reports/report-pdf.service");
const reports_service_1 = require("../reports/reports.service");
const notifications_service_1 = require("../notifications/notifications.service");
const INVOICE_SELECT = `
  *, client:clients(id, name, email, nif_cif, address, city, postal_code, country),
  project:projects(name)
`.trim();
const TENANT_SELECT = `
  name, logo_url, nif_cif, business_address, phone, email,
  primary_color, secondary_color, footer_text, invoice_prefix, quote_prefix
`.trim();
let PortalService = PortalService_1 = class PortalService {
    client;
    config;
    pdf;
    reportPdf;
    reports;
    notifications;
    logger = new common_1.Logger(PortalService_1.name);
    constructor(client, config, pdf, reportPdf, reports, notifications) {
        this.client = client;
        this.config = config;
        this.pdf = pdf;
        this.reportPdf = reportPdf;
        this.reports = reports;
        this.notifications = notifications;
    }
    getStripe() {
        const key = this.config.get('STRIPE_SECRET_KEY');
        return key ? new stripe_1.default(key, { apiVersion: '2026-05-27.dahlia' }) : null;
    }
    async getTenant(tenantId) {
        const { data } = await this.client.from('tenants').select(TENANT_SELECT).eq('id', tenantId).single();
        return data;
    }
    async getPublicInvoice(invoiceId) {
        const { data: invoice, error } = await this.client
            .from('invoices').select(INVOICE_SELECT).eq('id', invoiceId).single();
        if (error || !invoice)
            throw new common_1.NotFoundException('Factura no encontrada');
        const company = await this.getTenant(invoice.tenant_id);
        return { invoice, company };
    }
    async getClientPortal(clientId) {
        const { data: client, error: cErr } = await this.client
            .from('clients').select('id, name, email, nif_cif').eq('id', clientId).single();
        if (cErr || !client)
            throw new common_1.NotFoundException('Cliente no encontrado');
        const { data: invoices } = await this.client
            .from('invoices')
            .select(INVOICE_SELECT)
            .eq('client_id', clientId)
            .eq('type', 'invoice')
            .in('status', ['sent', 'viewed', 'paid', 'overdue', 'partially_paid', 'refunded'])
            .order('created_at', { ascending: false });
        const tenantId = invoices?.[0]?.tenant_id;
        const company = tenantId ? await this.getTenant(tenantId) : null;
        return { client, invoices: invoices ?? [], company };
    }
    async getClientInvoice(clientId, invoiceId) {
        const { data: invoice, error } = await this.client
            .from('invoices').select(INVOICE_SELECT).eq('id', invoiceId).eq('client_id', clientId).single();
        if (error || !invoice)
            throw new common_1.NotFoundException('Factura no encontrada');
        const company = await this.getTenant(invoice.tenant_id);
        return { invoice, company };
    }
    async getInvoicePdfUrl(clientId, invoiceId) {
        const { data: invoice, error } = await this.client
            .from('invoices').select('*, client:clients(*)').eq('id', invoiceId).eq('client_id', clientId).single();
        if (error || !invoice)
            throw new common_1.NotFoundException('Factura no encontrada');
        const tenant = await this.getTenant(invoice.tenant_id);
        const url = await this.pdf.generateAndStore(invoice, tenant);
        return { url };
    }
    async createPortalPaymentIntent(invoiceId, clientId) {
        const stripe = this.getStripe();
        if (!stripe)
            throw new common_1.BadRequestException('Stripe no está configurado en esta cuenta');
        const query = this.client.from('invoices')
            .select('id, invoice_number, total, currency, status, payment_plan, stripe_payment_intent_id, payment_plan_deposit_pi, tenant_id, client:clients(name, email)')
            .eq('id', invoiceId);
        if (clientId)
            query.eq('client_id', clientId);
        const { data: invoice, error } = await query.single();
        if (error || !invoice)
            throw new common_1.NotFoundException('Factura no encontrada');
        const inv = invoice;
        if (inv.status === 'paid')
            throw new common_1.BadRequestException('Esta factura ya está pagada');
        const plan = inv.payment_plan ?? 'full';
        const isSplit = plan === 'split_50_50';
        const isSecond = isSplit && inv.status === 'partially_paid';
        const total = inv.total ?? 0;
        if (total <= 0)
            throw new common_1.BadRequestException('El importe debe ser mayor que cero');
        const phaseAmount = isSplit ? Math.round(total * 0.5 * 100) : Math.round(total * 100);
        const phase = isSecond ? 'final' : (isSplit ? 'deposit' : 'full');
        const piField = isSecond ? 'payment_plan_deposit_pi' : 'stripe_payment_intent_id';
        const phaseLabel = isSecond ? 'Pagar saldo final (50%)' : isSplit ? 'Pagar inicio (50%)' : 'Pagar';
        const description = isSecond
            ? `${inv.invoice_number} — Pago final (50%)`
            : isSplit ? `${inv.invoice_number} — Pago inicio (50%)` : inv.invoice_number;
        const existingPiId = inv[piField];
        if (existingPiId) {
            const existing = await stripe.paymentIntents.retrieve(existingPiId);
            if (existing.status !== 'succeeded' && existing.status !== 'canceled') {
                return {
                    client_secret: existing.client_secret,
                    publishable_key: this.config.get('STRIPE_PUBLISHABLE_KEY'),
                    phase, phase_amount: phaseAmount / 100, phase_label: phaseLabel, is_split: isSplit,
                };
            }
        }
        const pi = await stripe.paymentIntents.create({
            amount: phaseAmount,
            currency: (inv.currency ?? 'EUR').toLowerCase(),
            description,
            metadata: { invoice_id: invoiceId, tenant_id: inv.tenant_id, payment_phase: phase },
            receipt_email: inv.client?.email ?? undefined,
        });
        await this.client.from('invoices').update({ [piField]: pi.id }).eq('id', invoiceId);
        return {
            client_secret: pi.client_secret,
            publishable_key: this.config.get('STRIPE_PUBLISHABLE_KEY'),
            phase, phase_amount: phaseAmount / 100, phase_label: phaseLabel, is_split: isSplit,
        };
    }
    async getPaymentStatus(invoiceId) {
        const { data } = await this.client.from('invoices')
            .select('status, invoice_number, total, currency').eq('id', invoiceId).single();
        return data;
    }
    async getClientQuotes(clientId) {
        const { data: client, error: cErr } = await this.client
            .from('clients').select('id, name, email, nif_cif').eq('id', clientId).single();
        if (cErr || !client)
            throw new common_1.NotFoundException('Cliente no encontrado');
        const { data: quotes } = await this.client
            .from('invoices')
            .select(INVOICE_SELECT)
            .eq('client_id', clientId)
            .eq('type', 'quote')
            .in('status', ['sent', 'viewed', 'accepted'])
            .order('created_at', { ascending: false });
        const tenantId = quotes?.[0]?.tenant_id;
        const company = tenantId ? await this.getTenant(tenantId) : null;
        return { client, quotes: quotes ?? [], company };
    }
    async getClientQuote(clientId, quoteId) {
        const { data: quote, error } = await this.client
            .from('invoices')
            .select(INVOICE_SELECT)
            .eq('id', quoteId)
            .eq('client_id', clientId)
            .eq('type', 'quote')
            .single();
        if (error || !quote)
            throw new common_1.NotFoundException('Presupuesto no encontrado');
        const company = await this.getTenant(quote.tenant_id);
        let report = null;
        const projectId = quote.project_id;
        const tenantId = quote.tenant_id;
        if (projectId) {
            const { data: r } = await this.client
                .from('design_reports')
                .select('id, ai_summary, ai_scope, ai_deliverables, ai_complexity, estimated_hours, hourly_rate, estimated_cost, work_sections, full_analysis')
                .eq('project_id', projectId)
                .eq('tenant_id', tenantId)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();
            if (r)
                report = r;
        }
        if (!report) {
            const { data: r } = await this.client
                .from('design_reports')
                .select('id, ai_summary, ai_scope, ai_deliverables, ai_complexity, estimated_hours, hourly_rate, estimated_cost, work_sections, full_analysis')
                .eq('client_id', clientId)
                .eq('tenant_id', tenantId)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();
            if (r)
                report = r;
        }
        return { quote, company, report };
    }
    async acceptQuote(clientId, quoteId, ip) {
        const { data: quote, error } = await this.client
            .from('invoices')
            .select('id, invoice_number, status, client_id, tenant_id, client:clients(name, email)')
            .eq('id', quoteId)
            .eq('client_id', clientId)
            .eq('type', 'quote')
            .single();
        if (error || !quote)
            throw new common_1.NotFoundException('Presupuesto no encontrado');
        if (quote.status === 'accepted')
            throw new common_1.BadRequestException('Este presupuesto ya fue aceptado');
        if (!['sent', 'viewed'].includes(quote.status)) {
            throw new common_1.BadRequestException('Este presupuesto no puede ser aceptado en su estado actual');
        }
        const clientName = quote.client?.name ?? 'Cliente';
        const acceptedAt = new Date().toISOString();
        const { error: updateErr } = await this.client.from('invoices').update({
            status: 'accepted',
            accepted_at: acceptedAt,
            accepted_by: clientName,
            accepted_ip: ip,
            updated_at: acceptedAt,
        }).eq('id', quoteId);
        if (updateErr)
            throw new common_1.BadRequestException(updateErr.message);
        try {
            const { data: tenant } = await this.client
                .from('tenants').select('name, email, primary_color').eq('id', quote.tenant_id).single();
            const quoteNumber = quote.invoice_number;
            const color = tenant?.primary_color ?? '#6366f1';
            const companyName = tenant?.name ?? '';
            if (tenant?.email) {
                await this.notifications.sendQuoteAcceptedEmail({
                    to: tenant.email,
                    quoteNumber,
                    clientName,
                    acceptedAt,
                    acceptedIp: ip,
                    companyName,
                    primaryColor: color,
                });
                this.logger.log(`Email de aceptación enviado al propietario: ${tenant.email}`);
            }
            const clientEmail = quote.client?.email;
            if (clientEmail) {
                await this.notifications.sendQuoteSignedConfirmationEmail({
                    to: clientEmail,
                    clientName,
                    quoteNumber,
                    acceptedAt,
                    companyName,
                    primaryColor: color,
                });
                this.logger.log(`Email de confirmación enviado al cliente: ${clientEmail}`);
            }
        }
        catch (e) {
            this.logger.warn(`No se pudo enviar notificación de aceptación: ${e.message}`);
        }
        this.logger.log(`Presupuesto ${quote.invoice_number} aceptado por ${clientName} desde ${ip}`);
        return {
            accepted: true,
            invoice_number: quote.invoice_number,
            accepted_at: acceptedAt,
            accepted_by: clientName,
            accepted_ip: ip,
        };
    }
    async getQuoteReportPdf(clientId, quoteId) {
        const { data: quote } = await this.client
            .from('invoices').select('client_id, tenant_id, invoice_number')
            .eq('id', quoteId).eq('client_id', clientId).single();
        if (!quote)
            throw new common_1.NotFoundException('Presupuesto no encontrado');
        const tenant = await this.getTenant(quote.tenant_id);
        const { data: report } = await this.client
            .from('design_reports')
            .select('full_analysis, ai_summary, ai_scope, ai_deliverables, ai_complexity, ai_complexity_reason, estimated_hours, hourly_rate, estimated_cost, work_sections')
            .eq('client_id', clientId)
            .eq('tenant_id', quote.tenant_id)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
        if (!report)
            throw new common_1.NotFoundException('Informe no encontrado para este presupuesto');
        let analysisData = report.full_analysis;
        if (!analysisData) {
            const transcription = report.transcription;
            if (transcription && transcription.length > 50) {
                try {
                    this.logger.log(`Regenerating full analysis for report (no full_analysis stored)...`);
                    analysisData = await this.reports.analyze(quote.tenant_id, {
                        transcription,
                        client_id: clientId,
                    });
                    await this.client.from('design_reports')
                        .update({ full_analysis: analysisData })
                        .eq('client_id', clientId)
                        .eq('tenant_id', quote.tenant_id);
                }
                catch (e) {
                    this.logger.warn(`Could not regenerate analysis: ${e.message}`);
                }
            }
            if (!analysisData) {
                analysisData = {
                    project_summary: report.ai_summary,
                    ai_scope: report.ai_scope,
                    ai_deliverables: report.ai_deliverables ?? [],
                    complexity: report.ai_complexity,
                    complexity_reason: report.ai_complexity_reason,
                    estimated_hours: report.estimated_hours,
                    work_sections: report.work_sections ?? [],
                };
            }
        }
        const { data: clientData } = await this.client
            .from('clients').select('name').eq('id', clientId).single();
        const mergedData = {
            ...analysisData,
            ...(report.work_sections?.length > 0 ? { work_sections: report.work_sections } : {}),
            ...(report.hourly_rate > 0 ? { hourly_rate: report.hourly_rate } : {}),
            client_name: clientData?.name ?? '',
        };
        const buffer = await this.reportPdf.generateExecutiveReport(mergedData, tenant);
        const path = `${quote.tenant_id}/${quoteId}-report.pdf`;
        await this.client.storage.from('invoices').upload(path, buffer, { contentType: 'application/pdf', upsert: true });
        const { data } = await this.client.storage.from('invoices').createSignedUrl(path, 60 * 60 * 24 * 7);
        return { url: data?.signedUrl ?? '' };
    }
    async getQuotePdfUrl(clientId, quoteId) {
        const { data: quote, error } = await this.client
            .from('invoices').select('*, client:clients(*)').eq('id', quoteId).eq('client_id', clientId).eq('type', 'quote').single();
        if (error || !quote)
            throw new common_1.NotFoundException('Presupuesto no encontrado');
        const tenant = await this.getTenant(quote.tenant_id);
        const url = await this.pdf.generateAndStore(quote, tenant);
        return { url };
    }
};
exports.PortalService = PortalService;
exports.PortalService = PortalService = PortalService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient,
        config_1.ConfigService,
        pdf_service_1.PdfService,
        report_pdf_service_1.ReportPdfService,
        reports_service_1.ReportsService,
        notifications_service_1.NotificationsService])
], PortalService);
//# sourceMappingURL=portal.service.js.map