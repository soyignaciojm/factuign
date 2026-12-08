import { Injectable, Inject, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { publicStorageUrl } from '../../common/public-url';
import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import Stripe from 'stripe';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { PdfService } from '../pdf/pdf.service';
import { ReportPdfService } from '../reports/report-pdf.service';
import { ReportsService } from '../reports/reports.service';
import { NotificationsService } from '../notifications/notifications.service';

const INVOICE_SELECT = `
  *, client:clients(id, name, email, nif_cif, address, city, postal_code, country),
  project:projects(name)
`.trim();

const TENANT_SELECT = `
  name, logo_url, nif_cif, business_address, phone, email,
  primary_color, secondary_color, footer_text, invoice_prefix, quote_prefix
`.trim();

@Injectable()
export class PortalService {
  private readonly logger = new Logger(PortalService.name);

  constructor(
    @Inject(SUPABASE_ADMIN) private client: SupabaseClient,
    private config: ConfigService,
    private pdf: PdfService,
    private reportPdf: ReportPdfService,
    private reports: ReportsService,
    private notifications: NotificationsService,
  ) {}

  private getStripe(): Stripe | null {
    const key = this.config.get<string>('STRIPE_SECRET_KEY');
    return key ? new Stripe(key, { apiVersion: '2026-05-27.dahlia' }) : null;
  }

  private async getTenant(tenantId: string) {
    const { data } = await this.client.from('tenants').select(TENANT_SELECT).eq('id', tenantId).single();
    return data;
  }

  /** Factura individual por su ID (pública) */
  async getPublicInvoice(invoiceId: string) {
    const { data: invoice, error } = await this.client
      .from('invoices').select(INVOICE_SELECT).eq('id', invoiceId).single();
    if (error || !invoice) throw new NotFoundException('Factura no encontrada');
    const company = await this.getTenant((invoice as any).tenant_id);
    return this.pdf.portalView(invoice, company);
  }

  /** Portal del cliente: todas sus facturas enviadas/pagadas */
  async getClientPortal(clientId: string) {
    const { data: client, error: cErr } = await this.client
      .from('clients').select('id, name, email, nif_cif').eq('id', clientId).single();
    if (cErr || !client) throw new NotFoundException('Cliente no encontrado');

    const { data: invoices } = await this.client
      .from('invoices')
      .select(INVOICE_SELECT)
      .eq('client_id', clientId)
      .eq('type', 'invoice')
      .in('status', ['sent', 'viewed', 'paid', 'overdue', 'partially_paid', 'refunded'])
      .order('created_at', { ascending: false });

    const tenantId = (invoices?.[0] as any)?.tenant_id;
    const company = tenantId ? await this.getTenant(tenantId) : null;

    return { client, invoices: invoices ?? [], company };
  }

  /** Factura en el contexto del portal de cliente (valida que pertenece al cliente) */
  async getClientInvoice(clientId: string, invoiceId: string) {
    const { data: invoice, error } = await this.client
      .from('invoices').select(INVOICE_SELECT).eq('id', invoiceId).eq('client_id', clientId).single();
    if (error || !invoice) throw new NotFoundException('Factura no encontrada');
    const company = await this.getTenant((invoice as any).tenant_id);
    return this.pdf.portalView(invoice, company);
  }

  /** Obtiene (o genera) la URL del PDF de la factura */
  async getInvoicePdfUrl(clientId: string, invoiceId: string) {
    const { data: invoice, error } = await this.client
      .from('invoices').select('*, client:clients(*)').eq('id', invoiceId).eq('client_id', clientId).single();
    if (error || !invoice) throw new NotFoundException('Factura no encontrada');

    // Generar si no existe
    const tenant = await this.getTenant(invoice.tenant_id);
    const url = await this.pdf.generateAndStore(invoice, tenant);
    return { url };
  }

  /** Crea o recupera un Payment Intent para el portal */
  async createPortalPaymentIntent(invoiceId: string, clientId?: string) {
    const stripe = this.getStripe();
    if (!stripe) throw new BadRequestException('Stripe no está configurado en esta cuenta');

    const query = this.client.from('invoices')
      .select('id, type, invoice_number, total, currency, status, payment_plan, stripe_payment_intent_id, payment_plan_deposit_pi, tenant_id, client:clients(name, email)')
      .eq('id', invoiceId);
    if (clientId) query.eq('client_id', clientId);

    const { data: invoice, error } = await query.single();
    if (error || !invoice) throw new NotFoundException('Factura no encontrada');
    const inv = invoice as any;
    if (inv.status === 'paid') throw new BadRequestException('Esta factura ya está pagada');
    // Solo se cobra una factura ya enviada: ni presupuestos, ni borradores, ni anuladas.
    if ((inv.type ?? 'invoice') !== 'invoice' || !['sent', 'viewed', 'overdue', 'partially_paid'].includes(inv.status)) {
      throw new BadRequestException('Esta factura no se puede pagar en este momento');
    }

    const plan    = inv.payment_plan ?? 'full';
    const isSplit = plan === 'split_50_50';
    const isSecond = isSplit && inv.status === 'partially_paid';

    const total = inv.total ?? 0;
    if (total <= 0) throw new BadRequestException('El importe debe ser mayor que cero');

    const phaseAmount = isSplit ? Math.round(total * 0.5 * 100) : Math.round(total * 100);
    const phase       = isSecond ? 'final' : (isSplit ? 'deposit' : 'full');
    const piField     = isSecond ? 'payment_plan_deposit_pi' : 'stripe_payment_intent_id';
    const phaseLabel  = isSecond ? 'Pagar saldo final (50%)' : isSplit ? 'Pagar inicio (50%)' : 'Pagar';
    const description = isSecond
      ? `${inv.invoice_number} — Pago final (50%)`
      : isSplit ? `${inv.invoice_number} — Pago inicio (50%)` : inv.invoice_number;

    // Reutilizar PI existente si sigue activo
    const existingPiId = inv[piField];
    if (existingPiId) {
      const existing = await stripe.paymentIntents.retrieve(existingPiId);
      if (existing.status !== 'succeeded' && existing.status !== 'canceled') {
        return {
          client_secret:   existing.client_secret,
          publishable_key: this.config.get('STRIPE_PUBLISHABLE_KEY'),
          phase, phase_amount: phaseAmount / 100, phase_label: phaseLabel, is_split: isSplit,
        };
      }
    }

    const pi = await stripe.paymentIntents.create({
      amount:   phaseAmount,
      currency: (inv.currency ?? 'EUR').toLowerCase(),
      description,
      metadata: { invoice_id: invoiceId, tenant_id: inv.tenant_id, payment_phase: phase },
      receipt_email: inv.client?.email ?? undefined,
    });

    await this.client.from('invoices').update({ [piField]: pi.id }).eq('id', invoiceId);
    return {
      client_secret:   pi.client_secret,
      publishable_key: this.config.get('STRIPE_PUBLISHABLE_KEY'),
      phase, phase_amount: phaseAmount / 100, phase_label: phaseLabel, is_split: isSplit,
    };
  }

  async getPaymentStatus(invoiceId: string) {
    const { data } = await this.client.from('invoices')
      .select('status, invoice_number, total, currency').eq('id', invoiceId).single();
    return data;
  }

  // ── Portal de presupuestos ─────────────────────────────────────────────────

  async getClientQuotes(clientId: string) {
    const { data: client, error: cErr } = await this.client
      .from('clients').select('id, name, email, nif_cif').eq('id', clientId).single();
    if (cErr || !client) throw new NotFoundException('Cliente no encontrado');

    const { data: quotes } = await this.client
      .from('invoices')
      .select(INVOICE_SELECT)
      .eq('client_id', clientId)
      .eq('type', 'quote')
      .in('status', ['sent', 'viewed', 'accepted'])
      .order('created_at', { ascending: false });

    const tenantId = (quotes?.[0] as any)?.tenant_id;
    const company  = tenantId ? await this.getTenant(tenantId) : null;

    return { client, quotes: quotes ?? [], company };
  }

  async getClientQuote(clientId: string, quoteId: string) {
    const { data: quote, error } = await this.client
      .from('invoices')
      .select(INVOICE_SELECT)
      .eq('id', quoteId)
      .eq('client_id', clientId)
      .eq('type', 'quote')
      .single();
    if (error || !quote) throw new NotFoundException('Presupuesto no encontrado');

    const company = await this.getTenant((quote as any).tenant_id);

    // Buscar informe ejecutivo vinculado al proyecto o al cliente del presupuesto
    let report: any = null;
    const projectId = (quote as any).project_id;
    const tenantId  = (quote as any).tenant_id;

    // Buscar por proyecto primero, luego por cliente (el client_id puede ser null en el informe)
    if (projectId) {
      const { data: r } = await this.client
        .from('design_reports')
        .select('id, ai_summary, ai_scope, ai_deliverables, ai_complexity, estimated_hours, hourly_rate, estimated_cost, work_sections, full_analysis')
        .eq('project_id', projectId)
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (r) report = r;
    }
    // Si no hay por proyecto, buscar por cliente
    if (!report) {
      const { data: r } = await this.client
        .from('design_reports')
        .select('id, ai_summary, ai_scope, ai_deliverables, ai_complexity, estimated_hours, hourly_rate, estimated_cost, work_sections, full_analysis')
        .eq('client_id', clientId)
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (r) report = r;
    }

    return { quote, company, report };
  }

  async acceptQuote(clientId: string, quoteId: string, ip: string) {
    const { data: quote, error } = await this.client
      .from('invoices')
      .select('id, invoice_number, status, client_id, tenant_id, client:clients(name, email)')
      .eq('id', quoteId)
      .eq('client_id', clientId)
      .eq('type', 'quote')
      .single();

    if (error || !quote) throw new NotFoundException('Presupuesto no encontrado');
    if ((quote as any).status === 'accepted') throw new BadRequestException('Este presupuesto ya fue aceptado');
    if (!['sent', 'viewed'].includes((quote as any).status)) {
      throw new BadRequestException('Este presupuesto no puede ser aceptado en su estado actual');
    }

    const clientName = (quote as any).client?.name ?? 'Cliente';
    const acceptedAt = new Date().toISOString();

    const { error: updateErr } = await this.client.from('invoices').update({
      status:      'accepted',
      accepted_at: acceptedAt,
      accepted_by: clientName,
      accepted_ip: ip,
      updated_at:  acceptedAt,
    }).eq('id', quoteId);

    if (updateErr) throw new BadRequestException(updateErr.message);

    // Notificar por email: propietario + cliente
    try {
      const { data: tenant } = await this.client
        .from('tenants').select('name, email, primary_color').eq('id', (quote as any).tenant_id).single();

      const quoteNumber  = (quote as any).invoice_number;
      const color        = tenant?.primary_color ?? '#6366f1';
      const companyName  = tenant?.name ?? '';

      // 1. Email al propietario
      if (tenant?.email) {
        await this.notifications.sendQuoteAcceptedEmail({
          to:           tenant.email,
          quoteNumber,
          clientName,
          acceptedAt,
          acceptedIp:   ip,
          companyName,
          primaryColor: color,
        });
        this.logger.log(`Email de aceptación enviado al propietario: ${tenant.email}`);
      }

      // 2. Email de confirmación al cliente
      const clientEmail = (quote as any).client?.email;
      if (clientEmail) {
        await this.notifications.sendQuoteSignedConfirmationEmail({
          to:           clientEmail,
          clientName,
          quoteNumber,
          acceptedAt,
          companyName,
          primaryColor: color,
        });
        this.logger.log(`Email de confirmación enviado al cliente: ${clientEmail}`);
      }
    } catch (e: any) {
      this.logger.warn(`No se pudo enviar notificación de aceptación: ${e.message}`);
    }

    this.logger.log(`Presupuesto ${(quote as any).invoice_number} aceptado por ${clientName} desde ${ip}`);

    return {
      accepted:       true,
      invoice_number: (quote as any).invoice_number,
      accepted_at:    acceptedAt,
      accepted_by:    clientName,
      accepted_ip:    ip,
    };
  }

  async getQuoteReportPdf(clientId: string, quoteId: string) {
    // Genera el PDF del informe ejecutivo vinculado al presupuesto
    const { data: quote } = await this.client
      .from('invoices').select('client_id, tenant_id, invoice_number')
      .eq('id', quoteId).eq('client_id', clientId).single();
    if (!quote) throw new NotFoundException('Presupuesto no encontrado');

    const tenant = await this.getTenant((quote as any).tenant_id);

    // Buscar informe con full_analysis
    const { data: report } = await this.client
      .from('design_reports')
      .select('full_analysis, ai_summary, ai_scope, ai_deliverables, ai_complexity, ai_complexity_reason, estimated_hours, hourly_rate, estimated_cost, work_sections')
      .eq('client_id', clientId)
      .eq('tenant_id', (quote as any).tenant_id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!report) throw new NotFoundException('Informe no encontrado para este presupuesto');

    // Usar full_analysis si existe; si no, regenerar con IA desde la transcripción guardada
    let analysisData: any = (report as any).full_analysis;
    if (!analysisData) {
      const transcription = (report as any).transcription;
      if (transcription && transcription.length > 50) {
        try {
          this.logger.log(`Regenerating full analysis for report (no full_analysis stored)...`);
          analysisData = await this.reports.analyze((quote as any).tenant_id, {
            transcription,
            client_id: clientId,
          });
          // Guardar para futuras consultas
          await this.client.from('design_reports')
            .update({ full_analysis: analysisData })
            .eq('client_id', clientId)
            .eq('tenant_id', (quote as any).tenant_id);
        } catch (e: any) {
          this.logger.warn(`Could not regenerate analysis: ${e.message}`);
        }
      }
      // Fallback si no hay transcripción o falló la regeneración
      if (!analysisData) {
        analysisData = {
          project_summary: (report as any).ai_summary,
          ai_scope:        (report as any).ai_scope,
          ai_deliverables: (report as any).ai_deliverables ?? [],
          complexity:      (report as any).ai_complexity,
          complexity_reason: (report as any).ai_complexity_reason,
          estimated_hours: (report as any).estimated_hours,
          work_sections:   (report as any).work_sections ?? [],
        };
      }
    }

    const { data: clientData } = await this.client
      .from('clients').select('name').eq('id', clientId).single();

    // Fusionar: full_analysis + work_sections/hourly_rate del registro (los datos editados por el usuario tienen prioridad)
    const mergedData = {
      ...analysisData,
      // Si el report tiene work_sections y hourly_rate propios (fuente de verdad del usuario), usarlos
      ...((report as any).work_sections?.length > 0 ? { work_sections: (report as any).work_sections } : {}),
      ...((report as any).hourly_rate > 0 ? { hourly_rate: (report as any).hourly_rate } : {}),
      client_name: (clientData as any)?.name ?? '',
    };

    const buffer = await this.reportPdf.generateExecutiveReport(mergedData, tenant);

    // Upload to storage and return signed URL
    const path = `${(quote as any).tenant_id}/${quoteId}-report.pdf`;
    await this.client.storage.from('invoices').upload(path, buffer, { contentType: 'application/pdf', upsert: true });
    const { data } = await this.client.storage.from('invoices').createSignedUrl(path, 60 * 60 * 24 * 7);
    return { url: publicStorageUrl(data?.signedUrl) };
  }

  async getQuotePdfUrl(clientId: string, quoteId: string) {
    const { data: quote, error } = await this.client
      .from('invoices').select('*, client:clients(*)').eq('id', quoteId).eq('client_id', clientId).eq('type', 'quote').single();
    if (error || !quote) throw new NotFoundException('Presupuesto no encontrado');
    const tenant = await this.getTenant((quote as any).tenant_id);
    const url = await this.pdf.generateAndStore(quote, tenant);
    return { url };
  }
}
