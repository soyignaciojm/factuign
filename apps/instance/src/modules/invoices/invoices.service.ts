import { Injectable, Inject, BadRequestException, Logger, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { SupabaseService } from '../../common/supabase.service';
import { CreateInvoiceDto, UpdateInvoiceDto, UpdateInvoiceStatusDto } from './dto/invoice.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { randomUUID as uuid } from 'crypto';

/** Un documento emitido (cualquier estado que no sea borrador) solo lo borra o lo reabre un administrador. */
export function canDelete(role: string | undefined, status: string | undefined): boolean {
  return role === 'admin' || status === 'draft';
}
export function canReopen(role: string | undefined, status: string | undefined): boolean {
  return role === 'admin' || status === 'draft';
}

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  constructor(
    private sb: SupabaseService,
    @Inject(SUPABASE_ADMIN) private client: SupabaseClient,
    private config: ConfigService,
    private notifications: NotificationsService,
  ) {}

  private async createStripePaymentLink(invoice: any, currency: string, tenantId: string): Promise<string | null> {
    const secretKey = this.config.get<string>('STRIPE_SECRET_KEY');
    if (!secretKey) return null;
    try {
      const Stripe = (await import('stripe')).default;
      const stripe = new Stripe(secretKey);
      const totalCents = Math.round(invoice.total * 100);
      if (totalCents <= 0) return null;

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
    } catch (err: any) {
      this.logger.warn(`Could not create Stripe payment link: ${err.message}`);
      return null;
    }
  }

  private calcTotals(items: any[], taxRate: number, discount: number) {
    const subtotal = items.reduce((a, i) => a + i.quantity * i.unit_price, 0);
    const tax_amount = subtotal * (taxRate / 100);
    // Un descuento mayor que el importe no deja la factura en negativo. Las rectificativas (líneas
    // en negativo, subtotal < 0) sí tienen total negativo y no se tocan.
    const raw = subtotal + tax_amount - discount;
    const total = subtotal >= 0 ? Math.max(0, raw) : raw;
    return { subtotal: +subtotal.toFixed(2), tax_amount: +tax_amount.toFixed(2), total: +total.toFixed(2) };
  }

  private async nextNumber(tenantId: string, type: 'invoice' | 'quote'): Promise<string> {
    const year = new Date().getFullYear();
    const { data, error } = await this.client.rpc('next_invoice_number', {
      p_tenant_id: tenantId, p_type: type, p_year: year,
    });
    if (error) throw new BadRequestException('Could not generate invoice number');

    const { data: tenant } = await this.client.from('tenants')
      .select('invoice_prefix,quote_prefix').eq('id', tenantId).single();
    const prefix = type === 'invoice' ? (tenant?.invoice_prefix ?? 'FAC') : (tenant?.quote_prefix ?? 'PRE');
    return `${prefix}-${year}-${String(data).padStart(4, '0')}`;
  }

  list(tenantId: string, q: any) {
    return this.sb.paginate(
      'invoices', tenantId,
      { ...q, searchFields: ['invoice_number'] },
      '*, client:clients(id,name,email), project:projects(id,name)',
      (query) => {
        if (q.status)    query = query.eq('status', q.status);
        if (q.type)      query = query.eq('type', q.type);
        if (q.client_id) query = query.eq('client_id', q.client_id);
        // Documentos de un proyecto o formación concretos (sin esto su ficha enseñaba todas las facturas).
        if (q.project_id) query = query.eq('project_id', q.project_id);
        return query;
      },
    );
  }

  get(tenantId: string, id: string) {
    return this.sb.findOne('invoices', id, tenantId, '*, client:clients(*), project:projects(*)');
  }

  async create(tenantId: string, dto: CreateInvoiceDto, opts: { skipPaymentLink?: boolean } = {}) {
    const taxRate   = dto.tax_rate ?? 0;   // sin IVA salvo que el documento lo pida
    const discount  = dto.discount_amount ?? 0;
    const currency  = dto.currency ?? 'EUR';
    const items     = dto.items.map(i => ({ ...i, id: i.id ?? uuid(), subtotal: +(i.quantity * i.unit_price).toFixed(2) }));
    const totals    = this.calcTotals(items, taxRate, discount);
    const invoice_number = await this.nextNumber(tenantId, dto.type);

    const invoice = await this.sb.create<any>('invoices', {
      ...dto, items, ...totals, invoice_number,
      tax_rate: taxRate, discount_amount: discount,
      tenant_id: tenantId, status: 'draft',
    });

    // Auto-crear payment link en Stripe solo para facturas
    if (dto.type === 'invoice' && !opts.skipPaymentLink) {
      const payment_link = await this.createStripePaymentLink({ ...invoice, invoice_number }, currency, tenantId);
      if (payment_link) {
        await this.client.from('invoices').update({ payment_link }).eq('id', invoice.id);
        return { ...invoice, payment_link };
      }
    }

    return invoice;
  }

  async update(tenantId: string, id: string, dto: UpdateInvoiceDto) {
    const existing = await this.sb.findOne('invoices', id, tenantId) as any;
    if (existing.status !== 'draft') {
      throw new BadRequestException('El documento no puede modificarse una vez emitido');
    }
    const payload: Record<string, unknown> = { ...dto };

    // No sobreescribir payment_link existente con string vacío desde el formulario
    if (!payload.payment_link) delete payload.payment_link;

    // Eliminar campos de fecha/UUID vacíos que rompen la validación de tipo en Supabase
    if (payload.due_date    === '') delete payload.due_date;
    if (payload.project_id  === '') delete payload.project_id;
    if (payload.template_id === '') delete payload.template_id;

    let newTotal = existing.total;
    if (dto.items) {
      const items    = dto.items.map(i => ({ ...i, id: i.id ?? uuid(), subtotal: +(i.quantity * i.unit_price).toFixed(2) }));
      const taxRate  = (dto.tax_rate as number) ?? 0;
      const discount = (dto.discount_amount as number) ?? 0;
      const totals   = this.calcTotals(items, taxRate, discount);
      newTotal = totals.total;
      Object.assign(payload, { items, ...totals });
    }

    const updated = await this.sb.update('invoices', id, tenantId, payload) as any;

    // Regenerar enlace Stripe si el importe cambió o si la factura no tiene enlace aún
    if (existing.type === 'invoice') {
      const totalChanged = newTotal !== existing.total;
      const noLink = !existing.payment_link;
      if (totalChanged || noLink) {
        const currency = (dto as any).currency ?? existing.currency ?? 'EUR';
        const link = await this.createStripePaymentLink(
          { ...existing, ...payload, total: newTotal },
          currency, tenantId,
        );
        if (link) {
          await this.client.from('invoices').update({ payment_link: link }).eq('id', id);
          return { ...updated, payment_link: link };
        }
      }
    }

    return updated;
  }

  async updateStatus(tenantId: string, id: string, dto: UpdateInvoiceStatusDto, role?: string) {
    const extra: Record<string, unknown> = {};
    // Una factura ya emitida solo la devuelve a borrador (y así la vuelve a dejar editable) un administrador.
    if (dto.status === 'draft' && role !== undefined && role !== 'admin') {
      const { data: cur } = await this.client.from('invoices').select('status').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
      if (cur && !canReopen(role, (cur as any).status)) throw new ForbiddenException('Solo un administrador puede devolver a borrador un documento ya emitido.');
    }
    if (dto.status === 'paid') extra.paid_at = new Date().toISOString();

    if (dto.status === 'sent') {
      extra.sent_at = new Date().toISOString();

      const invoice = await this.client
        .from('invoices')
        .select('*, client:clients(id, name, email)')
        .eq('id', id).eq('tenant_id', tenantId)
        .single()
        .then(r => r.data) as any;

      // Auto-crear payment link Stripe si no tiene (solo para facturas con importe positivo)
      if (invoice?.type === 'invoice' && !invoice.payment_link && (invoice.total ?? 0) > 0) {
        const link = await this.createStripePaymentLink(invoice, invoice.currency ?? 'EUR', tenantId);
        if (link) extra.payment_link = link;
      }

      // Actualizar estado antes de generar PDF (para que el PDF refleje "Enviada")
      await this.sb.update('invoices', id, tenantId, { status: dto.status, ...extra });

      // Enviar email al cliente si tiene dirección de email
      const clientEmail = invoice?.client?.email;
      if (clientEmail && invoice) {
        const { data: tenant } = await this.client
          .from('tenants').select('name, primary_color').eq('id', tenantId).single();

        const appUrl = this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');

        // Obtener URL del PDF si ya fue generado previamente
        const { data: pdfRow } = await this.client
          .from('invoices').select('pdf_url').eq('id', id).single();

        if (invoice.type === 'quote') {
          // Email de presupuesto: link al portal de aceptación
          const portalLink = `${appUrl}/portal/c/${invoice.client?.id}/quote/${id}`;
          await this.notifications.sendQuoteEmail({
            to:           clientEmail,
            clientName:   invoice.client?.name ?? '',
            quoteNumber:  invoice.invoice_number,
            total:        invoice.total,
            currency:     invoice.currency ?? 'EUR',
            portalLink,
            pdfUrl:       pdfRow?.pdf_url ?? undefined,
            companyName:  tenant?.name ?? '',
            primaryColor: tenant?.primary_color ?? '#6366f1',
          });
        } else {
          // Email de factura: link al portal de pago
          const portalLink = `${appUrl}/portal/c/${invoice.client?.id}/invoice/${id}`;
          await this.notifications.sendInvoiceEmail({
            to:           clientEmail,
            clientName:   invoice.client?.name ?? '',
            invoiceNumber: invoice.invoice_number,
            total:        invoice.total,
            currency:     invoice.currency ?? 'EUR',
            portalLink,
            pdfUrl:       pdfRow?.pdf_url ?? undefined,
            type:         invoice.type,
            companyName:  tenant?.name ?? '',
            primaryColor: tenant?.primary_color ?? '#6366f1',
          });
        }

        this.logger.log(`Email enviado a ${clientEmail} para ${invoice.invoice_number} (${invoice.type})`);
      }

      return invoice;
    }

    return this.sb.update('invoices', id, tenantId, { status: dto.status, ...extra });
  }

  async convertToInvoice(tenantId: string, quoteId: string) {
    const quote = await this.get(tenantId, quoteId) as any;
    if (quote.type !== 'quote') throw new BadRequestException('Only quotes can be converted');
    const invoice_number = await this.nextNumber(tenantId, 'invoice');
    const { client, project, id, created_at, updated_at, pdf_url, pdf_storage_path, stripe_payment_intent_id, ycloud_message_id, ...fields } = quote;
    const invoice = await this.sb.create<any>('invoices', {
      ...fields, invoice_number, type: 'invoice',
      status: 'draft', converted_from_id: quoteId,
      tenant_id: tenantId, pdf_url: null, stripe_payment_intent_id: null, ycloud_message_id: null,
    });

    // Marcar el presupuesto original como convertido
    await this.client.from('invoices').update({ status: 'converted' }).eq('id', quoteId).eq('tenant_id', tenantId);

    const payment_link = await this.createStripePaymentLink(invoice, invoice.currency ?? 'EUR', tenantId);
    if (payment_link) {
      await this.client.from('invoices').update({ payment_link }).eq('id', invoice.id);
      return { ...invoice, payment_link };
    }
    return invoice;
  }

  async createCreditNote(tenantId: string, originalId: string) {
    const original = await this.client
      .from('invoices')
      .select('*, client:clients(id, name, email)')
      .eq('id', originalId).eq('tenant_id', tenantId)
      .single()
      .then(r => r.data) as any;

    if (!original) throw new BadRequestException('Factura no encontrada');
    if (original.type !== 'invoice') throw new BadRequestException('Solo se puede rectificar una factura, no un presupuesto');
    if (['draft', 'cancelled', 'converted'].includes(original.status)) {
      throw new BadRequestException(`No se puede rectificar una factura en estado "${original.status}"`);
    }

    const year = new Date().getFullYear();

    const { data: tenant } = await this.client
      .from('tenants').select('currency, credit_note_prefix').eq('id', tenantId).single();

    // Prefijo configurable via env CREDIT_NOTE_PREFIX (por defecto 'R' — Rectificativa, RD 1619/2012)
    const rectPrefix = process.env.CREDIT_NOTE_PREFIX
      || this.config.get('CREDIT_NOTE_PREFIX')
      || (tenant as any)?.credit_note_prefix
      || 'R';

    // Serie independiente: contar rectificativas existentes este año para este tenant
    const { count } = await this.client
      .from('invoices')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .like('invoice_number', `${rectPrefix}-${year}-%`);

    const nextNum  = (count ?? 0) + 1;
    // Numeración independiente: R-YYYY-NNNN
    const rectNumber = `${rectPrefix}-${year}-${String(nextNum).padStart(4, '0')}`;

    // Items con importes negativos que cancelan la factura original
    const creditItems = (original.items ?? []).map((item: any) => ({
      ...item,
      unit_price: -(Math.abs(item.unit_price)),
      subtotal:   -(Math.abs(item.subtotal ?? item.quantity * item.unit_price)),
    }));

    const subtotal   = +(creditItems.reduce((a: number, i: any) => a + i.subtotal, 0)).toFixed(2);
    const tax_amount = +(subtotal * ((original.tax_rate ?? 0) / 100)).toFixed(2);
    const total      = +(subtotal + tax_amount - (original.discount_amount ?? 0)).toFixed(2);

    // Referencia obligatoria a la factura original (art. 13 RD 1619/2012)
    const notes = `FACTURA RECTIFICATIVA\nFactura original rectificada: ${original.invoice_number}\nMotivo: Anulación de la factura original.`;

    const { data: creditNote, error } = await this.client.from('invoices').insert({
      tenant_id:         tenantId,
      client_id:         original.client_id,
      type:              'invoice',
      status:            'draft',
      invoice_number:    rectNumber,
      items:             creditItems,
      subtotal,
      tax_rate:          original.tax_rate ?? 0,
      tax_amount,
      discount_amount:   original.discount_amount ?? 0,
      total,
      currency:          original.currency ?? tenant?.currency ?? 'EUR',
      notes,
      converted_from_id: originalId,
    }).select().single();

    if (error) throw new BadRequestException('Error creando la factura rectificativa: ' + error.message);

    // Marcar la factura original como reembolsada
    await this.client.from('invoices')
      .update({ status: 'refunded', updated_at: new Date().toISOString() })
      .eq('id', originalId).eq('tenant_id', tenantId);

    this.logger.log(`Factura rectificativa ${rectNumber} creada para ${original.invoice_number}`);
    return creditNote;
  }

  /** Borrar: un borrador lo borra cualquiera que pueda escribir; un documento ya emitido, solo un administrador. */
  async remove(tenantId: string, id: string, role?: string) {
    if (role !== undefined && role !== 'admin') {
      const { data: cur } = await this.client.from('invoices').select('status').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
      if (cur && !canDelete(role, (cur as any).status)) throw new ForbiddenException('Solo un administrador puede borrar un documento ya emitido. Si hay que anularlo, crea una rectificativa.');
    }
    return this.sb.remove('invoices', id, tenantId);
  }
  async generatePdf(tenantId: string, id: string, pdfService: any): Promise<string> {
    const invoice = await this.get(tenantId, id) as any;
    const { data: tenant } = await this.client.from('tenants').select('*').eq('id', tenantId).single();
    return pdfService.generateAndStore(invoice, tenant);
  }
}
