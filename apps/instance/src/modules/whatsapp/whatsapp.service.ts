import { Injectable, Inject, BadRequestException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { SupabaseService } from '../../common/supabase.service';
import { PdfService } from '../pdf/pdf.service';
import { SendInvoiceWhatsappDto } from './dto/send-whatsapp.dto';
import { YCloudProviderService } from './ycloud-provider.service';
import { InvoicesService } from '../invoices/invoices.service';

@Injectable()
export class WhatsappService {
  private readonly logger = new Logger(WhatsappService.name);

  constructor(
    private config: ConfigService,
    private sb: SupabaseService,
    private pdf: PdfService,
    private ycloud: YCloudProviderService,
    @Inject(SUPABASE_ADMIN) private client: SupabaseClient,
    private invoices: InvoicesService,
  ) {}

  /** Envía la factura/presupuesto por WhatsApp al cliente */
  async sendInvoice(tenantId: string, dto: SendInvoiceWhatsappDto) {
    const invoice = await this.sb.findOne<any>(
      'invoices', dto.invoice_id, tenantId, '*, client:clients(*)',
    );
    const { data: tenant } = await this.client.from('tenants').select('*').eq('id', tenantId).single();

    const phone = dto.phone ?? invoice.client?.phone_whatsapp;
    if (!phone) throw new BadRequestException('El cliente no tiene número de WhatsApp. Añádelo primero.');

    // Con Veri*factu, lo que se envía es la factura ya emitida (con su número y su registro), no el borrador.
    if (invoice.type === 'invoice' && invoice.status === 'draft') {
      const issued = await this.invoices.ensureIssued(tenantId, invoice.id);
      if (issued.invoice_number !== invoice.invoice_number) invoice.pdf_url = null;
      Object.assign(invoice, { invoice_number: issued.invoice_number, status: issued.status, issued_at: issued.issued_at, payment_link: issued.payment_link ?? invoice.payment_link });
    }

    // Generar PDF si no existe
    if (!invoice.pdf_url) {
      await this.pdf.generateAndStore(invoice, tenant);
      const { data: updated } = await this.client.from('invoices')
        .select('pdf_url').eq('id', dto.invoice_id).single();
      invoice.pdf_url = updated?.pdf_url;
    }

    const from = process.env.YCLOUD_PHONE_NUMBER_ID || this.config.get<string>('YCLOUD_PHONE_NUMBER_ID') || tenant?.phone || '';
    let messageId: string | undefined;

    // Enviar con plantilla si está configurada
    if (dto.template_name) {
      messageId = await this.sendTemplate(phone, from, dto.template_name, invoice, tenant);
    } else {
      // Mensaje libre con PDF adjunto
      const text = dto.message
        ?? `Hola ${invoice.client?.name ?? ''}! Te adjuntamos tu ${invoice.type === 'invoice' ? 'factura' : 'presupuesto'} ${invoice.invoice_number} por importe de ${this.fmt(invoice.total, invoice.currency)}.${invoice.stripe_payment_link ? `\n\nPuedes pagar aquí: ${invoice.stripe_payment_link}` : ''}`;

      messageId = await this.ycloud.sendText(phone, text, from);
    }

    // Actualizar invoice con estado YCloud
    await this.invoices.markSent(tenantId, dto.invoice_id, { ycloud_message_id: messageId, ycloud_status: 'sent' });

    this.logger.log(`WhatsApp sent: invoice ${invoice.invoice_number} → ${phone} (msg: ${messageId})`);
    return { success: true, message_id: messageId, phone };
  }

  private async sendTemplate(phone: string, from: string, templateName: string, invoice: any, tenant: any): Promise<string | undefined> {
    const params = [
      invoice.client?.name ?? '',
      invoice.invoice_number,
      this.fmt(invoice.total, invoice.currency),
      invoice.stripe_payment_link ?? tenant?.email ?? '',
    ];
    return this.ycloud.sendTemplate(phone, templateName, params, 'es_ES', from);
  }

  /** Lista plantillas disponibles en YCloud */
  async listTemplates() {
    return this.ycloud.listApprovedTemplates();
  }

  /** Procesa status callbacks de YCloud */
  async handleStatusCallback(payload: any) {
    const msgId = payload.whatsappMessage?.id ?? payload.id;
    if (!msgId) return;
    const status = payload.whatsappMessage?.status ?? payload.status;
    const statusMap: Record<string, string> = {
      sent: 'sent', delivered: 'delivered', read: 'read', failed: 'failed',
    };
    const ycloudStatus = statusMap[status] ?? 'sent';
    await this.client.from('invoices').update({ ycloud_status: ycloudStatus })
      .eq('ycloud_message_id', msgId);
  }

  private fmt(n: number, currency = 'EUR') {
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency }).format(n ?? 0);
  }
}
