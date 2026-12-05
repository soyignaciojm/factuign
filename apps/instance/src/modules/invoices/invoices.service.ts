import { Injectable, Inject, BadRequestException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { SupabaseService } from '../../common/supabase.service';
import { CreateInvoiceDto, UpdateInvoiceDto, UpdateInvoiceStatusDto } from './dto/invoice.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { randomUUID as uuid } from 'crypto';
import { verifactuSettings } from '../verifactu/fiscal.util';
import { appendRecord, buildAlta, buildAnulacion, isRectification, issueProblems, kindOf, totalsOf } from '../verifactu/registro';

/** Año de una fecha en la hora de la península: el de la serie de la factura. */
const yearEs = (d: Date) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', year: 'numeric' }).format(d));
/** Número de un borrador que todavía no tiene el definitivo (se le da al emitir). */
const provisionalNumber = () => `BORRADOR-${uuid().slice(0, 8).toUpperCase()}`;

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

  private async tenantOf(tenantId: string): Promise<any> {
    const { data } = await this.client.from('tenants').select('*').eq('id', tenantId).single();
    return data ?? null;
  }

  /** Prefijo de las rectificativas: variable CREDIT_NOTE_PREFIX, el de la empresa o «R» (RD 1619/2012: serie propia). */
  private creditPrefix(tenant: any): string {
    return process.env.CREDIT_NOTE_PREFIX || this.config.get('CREDIT_NOTE_PREFIX') || tenant?.credit_note_prefix || 'R';
  }

  /** Siguiente número de la serie: facturas, presupuestos o rectificativas, cada una con su contador por año. */
  private async nextNumber(tenantId: string, type: 'invoice' | 'quote' | 'credit_note', tenant?: any, year = new Date().getFullYear()): Promise<string> {
    const { data, error } = await this.client.rpc('next_invoice_number', {
      p_tenant_id: tenantId, p_type: type, p_year: year,
    });
    if (error) throw new BadRequestException('Could not generate invoice number');

    const t = tenant ?? (await this.client.from('tenants')
      .select('invoice_prefix,quote_prefix').eq('id', tenantId).single()).data;
    const prefix = type === 'credit_note' ? this.creditPrefix(t) : type === 'invoice' ? (t?.invoice_prefix ?? 'FAC') : (t?.quote_prefix ?? 'PRE');
    return `${prefix}-${year}-${String(data).padStart(4, '0')}`;
  }

  async list(tenantId: string, q: any) {
    const page = await this.listPage(tenantId, q);
    // Estado del registro de cada factura emitida ante la Agencia Tributaria (el último de cada una).
    const issued = (page.data as any[]).filter(i => i.issued_at).map(i => i.id);
    if (!issued.length) return page;
    const { data: recs } = await this.client.from('verifactu_records').select('invoice_id,kind,status,seq,last_error')
      .eq('tenant_id', tenantId).in('invoice_id', issued).eq('superseded', false).order('seq', { ascending: true });
    const last = new Map<string, any>();
    for (const r of (recs ?? []) as any[]) last.set(r.invoice_id, r);
    for (const i of page.data as any[]) {
      const r = last.get(i.id);
      if (r) i.verifactu = { kind: r.kind, status: r.status, error: r.last_error ?? null };
    }
    return page;
  }

  private listPage(tenantId: string, q: any) {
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

  async create(tenantId: string, dto: CreateInvoiceDto) {
    const taxRate   = dto.tax_rate ?? 0;   // sin IVA salvo que el documento lo pida
    const discount  = dto.discount_amount ?? 0;
    const currency  = dto.currency ?? 'EUR';
    const items     = dto.items.map(i => ({ ...i, id: i.id ?? uuid(), subtotal: +(i.quantity * i.unit_price).toFixed(2) }));
    // Con Veri*factu, la factura nace sin número (se le da al emitirla, para que la serie no tenga
    // huecos) y sus totales llevan el IVA de cada línea.
    const tenant    = dto.type === 'invoice' ? await this.tenantOf(tenantId) : null;
    const vf        = verifactuSettings(tenant).enabled && dto.type === 'invoice';
    if (vf && currency !== 'EUR') throw new BadRequestException('Con Veri*factu las facturas se emiten en euros.');
    const totals    = vf
      ? totalsOf({ items, tax_rate: taxRate, discount_amount: discount, zero_tax_reason: dto.zero_tax_reason })
      : this.calcTotals(items, taxRate, discount);
    const invoice_number = vf ? provisionalNumber() : await this.nextNumber(tenantId, dto.type, tenant ?? undefined);

    const invoice = await this.sb.create<any>('invoices', {
      ...dto, items, ...totals, invoice_number,
      tax_rate: taxRate, discount_amount: discount,
      tenant_id: tenantId, status: 'draft',
      ...(dto.operation_date === '' ? { operation_date: null } : {}),
    });

    // Auto-crear payment link en Stripe solo para facturas (con Veri*factu, al emitir: lleva el número)
    if (dto.type === 'invoice' && !vf) {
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

    // El número, el estado y los datos de la emisión no se cambian desde el formulario.
    for (const k of ['invoice_number', 'status', 'type', 'issued_at', 'number_reserved_at', 'annulled_at', 'issue_snapshot', 'tax_breakdown', 'converted_from_id']) delete payload[k];
    if (payload.operation_date === '') payload.operation_date = null;
    // Una rectificativa no deja de serlo: su tipo lo fijó createCreditNote.
    if (String((existing as any).invoice_kind ?? '').startsWith('R')) delete payload.invoice_kind;

    const vf = existing.type === 'invoice' && verifactuSettings(await this.tenantOf(tenantId)).enabled;
    if (vf && ((dto as any).currency ?? existing.currency ?? 'EUR') !== 'EUR') throw new BadRequestException('Con Veri*factu las facturas se emiten en euros.');

    let newTotal = existing.total;
    if (dto.items) {
      const items    = dto.items.map(i => ({ ...i, id: i.id ?? uuid(), subtotal: +(i.quantity * i.unit_price).toFixed(2) }));
      const taxRate  = (dto.tax_rate as number) ?? 0;
      const discount = (dto.discount_amount as number) ?? 0;
      const totals   = vf
        ? totalsOf({ items, tax_rate: taxRate, discount_amount: discount, zero_tax_reason: dto.zero_tax_reason ?? existing.zero_tax_reason })
        : this.calcTotals(items, taxRate, discount);
      newTotal = totals.total;
      Object.assign(payload, { items, ...totals });
    }

    const updated = await this.sb.update('invoices', id, tenantId, payload) as any;

    // Regenerar enlace Stripe si el importe cambió o si la factura no tiene enlace aún
    if (existing.type === 'invoice' && !vf) {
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

  async updateStatus(tenantId: string, id: string, dto: UpdateInvoiceStatusDto) {
    const existing = await this.sb.findOne<any>('invoices', id, tenantId);
    if (existing?.type === 'invoice') {
      // Una factura que ya salió no vuelve a ser un borrador editable.
      if (dto.status === 'draft' && existing.status !== 'draft') {
        throw new BadRequestException('Una factura emitida no vuelve a borrador: se rectifica o se anula.');
      }
      const tenant = await this.tenantOf(tenantId);
      if (verifactuSettings(tenant).enabled) {
        if (existing.annulled_at) throw new BadRequestException('Una factura anulada no cambia de estado.');
        if (dto.status === 'cancelled' && existing.issued_at) return this.annul(tenant, existing);
        // Cualquier paso que saque la factura de borrador la emite: número, fecha y registro.
        if (!existing.issued_at && !['draft', 'cancelled'].includes(dto.status)) {
          const issued = await this.issue(tenant, existing, dto.status);
          if (dto.status !== 'sent' && dto.status !== 'paid') return issued;
        }
      }
    }

    const extra: Record<string, unknown> = {};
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

        const appUrl = this.config.get('APP_URL', 'http://localhost:4000');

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
    const tenant = await this.tenantOf(tenantId);
    const vf = verifactuSettings(tenant).enabled;
    const invoice_number = vf ? provisionalNumber() : await this.nextNumber(tenantId, 'invoice', tenant ?? undefined);
    const { client, project, id, created_at, updated_at, pdf_url, pdf_storage_path, stripe_payment_intent_id, ycloud_message_id, ...fields } = quote;
    if (vf) Object.assign(fields, totalsOf(fields));
    const invoice = await this.sb.create<any>('invoices', {
      ...fields, invoice_number, type: 'invoice',
      status: 'draft', converted_from_id: quoteId,
      tenant_id: tenantId, pdf_url: null, stripe_payment_intent_id: null, ycloud_message_id: null,
    });

    // Marcar el presupuesto original como convertido
    await this.client.from('invoices').update({ status: 'converted' }).eq('id', quoteId).eq('tenant_id', tenantId);

    if (vf) return invoice;   // el enlace de pago se crea al emitir, con el número definitivo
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

    const tenant = await this.tenantOf(tenantId);
    const vf = verifactuSettings(tenant).enabled;
    if (vf) {
      if (!original.issued_at) throw new BadRequestException('Esta factura no está emitida: no hay nada que rectificar.');
      if (original.annulled_at) throw new BadRequestException('Esta factura está anulada.');
      if (isRectification(kindOf(original))) throw new BadRequestException('Una rectificativa no se rectifica: se hace otra sobre la factura original.');
      const { data: open } = await this.client.from('invoices').select('id, invoice_number, status')
        .eq('tenant_id', tenantId).eq('converted_from_id', originalId).neq('status', 'cancelled');
      if ((open ?? []).length) throw new BadRequestException(`Esta factura ya tiene una rectificativa (${(open as any[])[0].invoice_number}).`);
    }
    // Serie propia de las rectificativas. Con Veri*factu el número se da al emitirla.
    const rectNumber = vf ? provisionalNumber() : await this.nextNumber(tenantId, 'credit_note', tenant ?? undefined);

    // Items con importes negativos que cancelan la factura original
    const creditItems = (original.items ?? []).map((item: any) => ({
      ...item,
      unit_price: -(Math.abs(item.unit_price)),
      subtotal:   -(Math.abs(item.subtotal ?? item.quantity * item.unit_price)),
    }));

    let subtotal   = +(creditItems.reduce((a: number, i: any) => a + i.subtotal, 0)).toFixed(2);
    let tax_amount = +(subtotal * ((original.tax_rate ?? 0) / 100)).toFixed(2);
    let total      = +(subtotal + tax_amount - (original.discount_amount ?? 0)).toFixed(2);
    // Con Veri*factu la rectificativa es el espejo exacto de la original, tramo a tramo de IVA.
    const fiscal: Record<string, unknown> = {};
    if (vf) {
      const o = totalsOf(original);
      subtotal = -o.subtotal; tax_amount = -o.tax_amount; total = -o.total;
      Object.assign(fiscal, {
        invoice_kind: kindOf(original) === 'F2' ? 'R5' : 'R1', rectification_type: 'I',
        rectification_reason: 'Anulación de la factura original', zero_tax_reason: original.zero_tax_reason ?? null,
      });
    }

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
      discount_amount:   vf ? 0 : (original.discount_amount ?? 0),
      total,
      currency:          original.currency ?? tenant?.currency ?? 'EUR',
      notes,
      converted_from_id: originalId,
      ...fiscal,
    }).select().single();

    if (error) throw new BadRequestException('Error creando la factura rectificativa: ' + error.message);

    // Marcar la factura original como reembolsada (con Veri*factu, cuando la rectificativa se emite)
    if (!vf) {
      await this.client.from('invoices')
        .update({ status: 'refunded', updated_at: new Date().toISOString() })
        .eq('id', originalId).eq('tenant_id', tenantId);
    }

    this.logger.log(`Factura rectificativa ${rectNumber} creada para ${original.invoice_number}`);
    return creditNote;
  }

  async remove(tenantId: string, id: string) {
    const existing = await this.sb.findOne<any>('invoices', id, tenantId);
    if (existing?.type === 'invoice' && (existing.status !== 'draft' || existing.issued_at || existing.number_reserved_at)) {
      throw new BadRequestException('Una factura emitida no se borra: se rectifica o se anula. Solo se borran los borradores.');
    }
    return this.sb.remove('invoices', id, tenantId);
  }

  // ── Emisión (Veri*factu) ─────────────────────────────────────

  /**
   * Emite una factura: comprueba que tiene todo lo que exige el reglamento, le da su número
   * definitivo y crea su registro de facturación encadenado. Es el único camino por el que una
   * factura deja de ser un borrador cuando Veri*factu está activo.
   */
  private async issue(tenant: any, invoice: any, status: string): Promise<any> {
    const tenantId = tenant.id;
    const { data: client } = await this.client.from('clients').select('*').eq('id', invoice.client_id).eq('tenant_id', tenantId).maybeSingle();
    const kind = kindOf(invoice);
    const original = isRectification(kind) && invoice.converted_from_id
      ? (await this.client.from('invoices').select('*').eq('id', invoice.converted_from_id).eq('tenant_id', tenantId).maybeSingle()).data
      : null;

    const problems = issueProblems(tenant, invoice, client ?? null);
    if (isRectification(kind) && !original) problems.push('No se encuentra la factura que rectifica.');
    if (problems.length) throw new BadRequestException(`La factura no se puede emitir todavía. ${problems.join(' ')}`);

    const now = new Date();
    // El número se reserva antes de registrar: si el registro falla, la factura conserva su número
    // y se reintenta, sin dejar un hueco en la serie.
    let number = invoice.invoice_number;
    const totals = totalsOf(invoice);
    if (!invoice.number_reserved_at) {
      number = await this.nextNumber(tenantId, isRectification(kind) ? 'credit_note' : 'invoice', tenant, yearEs(now));
    }
    const { error: reserveError } = await this.client.from('invoices')
      .update({ invoice_number: number, number_reserved_at: invoice.number_reserved_at ?? now.toISOString(), subtotal: totals.subtotal, tax_amount: totals.tax_amount, total: totals.total, invoice_kind: kind })
      .eq('id', invoice.id).eq('tenant_id', tenantId);
    if (reserveError) throw new BadRequestException(`No se ha podido numerar la factura: ${reserveError.message}`);
    const numbered = { ...invoice, invoice_number: number, invoice_kind: kind };

    try {
      await appendRecord(this.client, tenantId, head => buildAlta({ tenant, invoice: numbered, client: client ?? null, original, head, now, env: verifactuSettings(tenant).env, status }));
    } catch (err: any) {
      this.logger.error(`No se ha podido registrar la factura ${number}: ${err.message}`);
      throw new BadRequestException('No se ha podido registrar la factura. Vuelve a intentarlo: conserva su número.');
    }

    const extra: Record<string, unknown> = {};
    if (totals.total > 0 && !invoice.payment_link) {
      const link = await this.createStripePaymentLink({ ...numbered, total: totals.total }, 'EUR', tenantId);
      if (link) extra.payment_link = link;
    }
    if (Object.keys(extra).length) await this.client.from('invoices').update(extra).eq('id', invoice.id).eq('tenant_id', tenantId);
    // La original queda rectificada cuando su rectificativa existe de verdad.
    if (original) {
      await this.client.from('invoices').update({ status: 'refunded', updated_at: now.toISOString() }).eq('id', original.id).eq('tenant_id', tenantId);
    }
    this.logger.log(`Factura ${number} emitida y registrada`);
    return this.sb.findOne<any>('invoices', invoice.id, tenantId);
  }

  /** Anula una factura emitida: no se borra, se añade a la cadena su registro de anulación. */
  private async annul(tenant: any, invoice: any): Promise<any> {
    const { data: alta } = await this.client.from('verifactu_records').select('*')
      .eq('tenant_id', tenant.id).eq('invoice_id', invoice.id).eq('kind', 'alta').maybeSingle();
    if (!alta) throw new BadRequestException('Esta factura no tiene registro de facturación: no se puede anular.');
    try {
      await appendRecord(this.client, tenant.id, head => buildAnulacion({ tenant, invoice, alta, head, now: new Date(), env: alta.env ?? verifactuSettings(tenant).env }));
    } catch (err: any) {
      this.logger.error(`No se ha podido anular la factura ${invoice.invoice_number}: ${err.message}`);
      throw new BadRequestException('No se ha podido anular la factura. Vuelve a intentarlo.');
    }
    this.logger.log(`Factura ${invoice.invoice_number} anulada`);
    return this.sb.findOne<any>('invoices', invoice.id, tenant.id);
  }

  /**
   * Cambio de estado que llega de un cobro (Stripe), no de una persona. Sin Veri*factu hace lo de
   * siempre. Con Veri*factu, cobrar un borrador lo emite; si le faltan datos fiscales se apunta el
   * cobro y la factura sigue en borrador hasta que alguien los complete. Una devolución no cambia la
   * factura: hace falta una rectificativa.
   */
  async applyPaymentStatus(tenantId: string, id: string, status: 'paid' | 'partially_paid' | 'overdue' | 'refunded', paidAt?: string): Promise<string | null> {
    const stamp = new Date().toISOString();
    const patch: Record<string, unknown> = { status, updated_at: stamp, ...(status === 'paid' ? { paid_at: paidAt ?? stamp } : {}) };
    const { data: invoice } = await this.client.from('invoices').select('*').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
    const tenant = invoice?.type === 'invoice' ? await this.tenantOf(tenantId) : null;
    if (!invoice || !verifactuSettings(tenant).enabled) {
      await this.client.from('invoices').update(patch).eq('id', id).eq('tenant_id', tenantId);
      return status;
    }
    if (invoice.annulled_at) return null;
    if (status === 'refunded') {
      this.logger.warn(`Devolución en Stripe de la factura ${invoice.invoice_number}: hay que hacer su rectificativa`);
      return null;
    }
    if (!invoice.issued_at) {
      if (status === 'overdue') return null;
      try {
        await this.issue(tenant, invoice, status);
      } catch (err: any) {
        this.logger.warn(`Cobro de una factura sin emitir (${invoice.invoice_number}): ${err.message}`);
        if (status === 'paid') await this.client.from('invoices').update({ paid_at: paidAt ?? stamp, updated_at: stamp }).eq('id', id).eq('tenant_id', tenantId);
        return null;
      }
    }
    await this.client.from('invoices').update(patch).eq('id', id).eq('tenant_id', tenantId);
    return status;
  }

  /** Marca la factura como enviada después de mandarla por otro canal (WhatsApp). */
  async markSent(tenantId: string, id: string, extra: Record<string, unknown> = {}): Promise<void> {
    const invoice = await this.sb.findOne<any>('invoices', id, tenantId);
    const stamp = new Date().toISOString();
    if (invoice.status === 'draft' && invoice.type === 'invoice') {
      const tenant = await this.tenantOf(tenantId);
      if (verifactuSettings(tenant).enabled && !invoice.issued_at) await this.issue(tenant, invoice, 'sent');
    }
    await this.client.from('invoices').update({ ...extra, sent_at: stamp, status: invoice.status === 'draft' ? 'sent' : invoice.status, updated_at: stamp })
      .eq('id', id).eq('tenant_id', tenantId);
  }

  /** Emite la factura si todavía es un borrador y Veri*factu está activo (antes de generar lo que se le envía al cliente). */
  async ensureIssued(tenantId: string, id: string): Promise<any> {
    const invoice = await this.sb.findOne<any>('invoices', id, tenantId);
    if (invoice.type !== 'invoice' || invoice.issued_at) return invoice;
    const tenant = await this.tenantOf(tenantId);
    return verifactuSettings(tenant).enabled ? this.issue(tenant, invoice, 'sent') : invoice;
  }
  async generatePdf(tenantId: string, id: string, pdfService: any): Promise<string> {
    const invoice = await this.get(tenantId, id) as any;
    const { data: tenant } = await this.client.from('tenants').select('*').eq('id', tenantId).single();
    return pdfService.generateAndStore(invoice, tenant);
  }
}
