import { Injectable, Inject, Logger } from '@nestjs/common';
import { pdfEnginePath } from '../../common/pdf-engine';
import { esc, safeColor, safeImageUrl } from '../../common/html.util';
import { publicStorageUrl } from '../../common/public-url';
import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { qrOf } from '../verifactu/registro';

/** QR y leyenda de una factura emitida con Veri*factu. */
export interface VerifactuMark { url: string; qr: string; legend: string }
const VF_LEGEND = 'Factura verificable en la sede electrónica de la AEAT';
const ZERO_TAX_TEXT: Record<string, string> = {
  E1: 'Operación exenta de IVA (art. 20 de la Ley 37/1992).', E2: 'Operación exenta de IVA (art. 21 de la Ley 37/1992).', E3: 'Operación exenta de IVA (art. 22 de la Ley 37/1992).',
  E4: 'Operación exenta de IVA (arts. 23 y 24 de la Ley 37/1992).', E5: 'Operación exenta de IVA (art. 25 de la Ley 37/1992).', E6: 'Operación exenta de IVA.',
  N1: 'Operación no sujeta a IVA (arts. 7 y 14 de la Ley 37/1992).', N2: 'Operación no sujeta a IVA por reglas de localización.', S2: 'Inversión del sujeto pasivo.',
};

@Injectable()
export class PdfService {
  private readonly logger = new Logger(PdfService.name);

  constructor(
    private config: ConfigService,
    @Inject(SUPABASE_ADMIN) private sb: SupabaseClient,
  ) {}

  private getCustomTemplate(): string | null {
    const path = join(process.cwd(), 'pdf-template.html');
    if (!existsSync(path)) return null;
    return readFileSync(path, 'utf8');
  }

  /**
   * QR tributario de una factura emitida con Veri*factu (nivel M de corrección, como pide el
   * reglamento) o null si la factura no tiene registro de facturación.
   */
  async verifactuMark(invoice: any): Promise<VerifactuMark | null> {
    if (!invoice?.issued_at) return null;
    const { data: rec } = await this.sb.from('verifactu_records').select('emitter_nif,invoice_number,invoice_date,total,env')
      .eq('invoice_id', invoice.id).eq('kind', 'alta').maybeSingle();
    if (!rec) return null;
    const url = qrOf(rec.env === 'prod' ? 'prod' : 'test', rec);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const qr: string = await require('qrcode').toDataURL(url, { errorCorrectionLevel: 'M', margin: 3, width: 472 });
    return { url, qr, legend: VF_LEGEND };
  }

  /**
   * La factura emitida se pinta con los datos de emisor y cliente que tenía al emitirse, no con los
   * de hoy: cambiar después la ficha del cliente o de la empresa no cambia una factura ya expedida.
   */
  private issuedView(invoice: any, tenant: any): { invoice: any; tenant: any } {
    const snap = invoice.issue_snapshot;
    if (!invoice.issued_at || !snap) return { invoice, tenant };
    const e = snap.emitter ?? {}, c = snap.client;
    return {
      tenant: { ...tenant, name: e.name ?? tenant.name, nif_cif: e.nif ?? tenant.nif_cif, business_address: e.address ?? tenant.business_address },
      invoice: {
        ...invoice,
        client: c ? { ...invoice.client, name: c.name, company: null, nif_cif: c.nif, email: c.email ?? invoice.client?.email,
          address: [c.address, [c.postal_code, c.city].filter(Boolean).join(' '), c.country && c.country !== 'ES' ? c.country : ''].filter(Boolean).join(', ') } : invoice.client,
      },
    };
  }

  /** La factura tal como se enseña en el portal: con su QR y con los datos que tenía al emitirse. */
  async portalView(invoice: any, company: any): Promise<{ invoice: any; company: any }> {
    const mark = await this.verifactuMark(invoice).catch(() => null);
    if (!mark) return { invoice, company };
    const view = this.issuedView(invoice, company ?? {});
    return { invoice: { ...view.invoice, verifactu: mark }, company: view.tenant };
  }

  async generateAndStore(invoice: any, tenant: any): Promise<string> {
    // La factura emitida tiene un único PDF: el que se generó entonces. No se vuelve a pintar.
    if (invoice.issued_at && invoice.issued_pdf_path) {
      const { data } = await this.sb.storage.from('invoices').createSignedUrl(invoice.issued_pdf_path, 60 * 60 * 24 * 7);
      if (data?.signedUrl) return publicStorageUrl(data.signedUrl);
    }
    const mark = await this.verifactuMark(invoice);
    const view = mark ? this.issuedView(invoice, tenant) : { invoice, tenant };
    const customTemplate = this.getCustomTemplate();
    const html = customTemplate ? this.renderTemplate(customTemplate, view.invoice, view.tenant, mark) : this.buildHtml(view.invoice, view.tenant, mark);
    const pdfBuffer = await this.renderPdf(html);
    const isPdf = pdfBuffer[0] === 0x25 && pdfBuffer[1] === 0x50; // %P = PDF magic
    const ext = isPdf ? 'pdf' : 'html';
    const path = mark ? `${tenant.id}/emitidas/${invoice.id}.${ext}` : `${tenant.id}/${invoice.id}.${ext}`;
    const { error } = await this.sb.storage.from('invoices').upload(path, pdfBuffer, {
      contentType: isPdf ? 'application/pdf' : 'text/html; charset=utf-8', upsert: true,
    });
    if (error) throw new Error(`Storage upload failed: ${error.message}`);

    const { data } = await this.sb.storage.from('invoices').createSignedUrl(path, 60 * 60 * 24 * 7); // 7 days
    const url = publicStorageUrl(data?.signedUrl);

    await this.sb.from('invoices').update({ pdf_url: url, pdf_storage_path: path, ...(mark && isPdf ? { issued_pdf_path: path } : {}) })
      .eq('id', invoice.id);

    this.logger.log(`PDF generated for invoice ${invoice.invoice_number}: ${path}`);
    return url;
  }

  async getSignedUrl(storagePath: string, expiresIn = 3600): Promise<string> {
    const { data } = await this.sb.storage.from('invoices').createSignedUrl(storagePath, expiresIn);
    return publicStorageUrl(data?.signedUrl);
  }

  private async renderPdf(html: string): Promise<Buffer> {
    const { execFileSync } = await import('child_process');
    const { writeFileSync, readFileSync, unlinkSync, existsSync } = await import('fs');
    const tmpId   = `pdf-inv-${Date.now()}`;
    const tmpHtml = `/tmp/${tmpId}.html`;
    const tmpPdf  = `/tmp/${tmpId}.pdf`;
    try {
      writeFileSync(tmpHtml, html, 'utf8');
      execFileSync(process.execPath, [pdfEnginePath(), tmpHtml, tmpPdf], { timeout: 30000 });
      const pdf = readFileSync(tmpPdf);
      return pdf;
    } catch (err: any) {
      this.logger.warn(`PDF engine failed: ${err.message?.slice(0, 80)}`);
      const printHtml = html.replace('</head>', '<script>window.onload=()=>{window.print()}</script></head>');
      return Buffer.from(printHtml, 'utf-8');
    } finally {
      try { if (existsSync(tmpHtml)) unlinkSync(tmpHtml); } catch {}
      try { if (existsSync(tmpPdf))  unlinkSync(tmpPdf);  } catch {}
    }
  }

  private renderTemplate(template: string, invoice: any, tenant: any, mark?: VerifactuMark | null): string {
    const primary   = safeColor(tenant.primary_color, '#6366f1');
    const secondary = safeColor(tenant.secondary_color, '#1e293b');
    const items     = invoice.items ?? [];
    const hasTax    = this.hasTax(invoice);
    const itemRows  = items.map((i: any) => `
      <tr>
        <td style="text-align:left;vertical-align:top;white-space:pre-line">${esc(i.description)}</td>
        <td style="text-align:center;vertical-align:top">${esc(i.quantity)}</td>
        <td style="text-align:right;vertical-align:top">${this.fmt(i.unit_price, invoice.currency)}</td>
${hasTax ? `        <td style="text-align:right;vertical-align:top">${esc(i.tax_rate ?? invoice.tax_rate ?? 0)}%</td>
` : ''}        <td style="text-align:right;vertical-align:top">${this.fmt(i.subtotal, invoice.currency)}</td>
      </tr>`).join('');

    const logoUrl = safeImageUrl(tenant.logo_url);
    const logoHtml = logoUrl
      ? `<img src="${esc(logoUrl)}" style="max-height:50px;max-width:160px;object-fit:contain">`
      : `<span style="font-size:22px;font-weight:700">${esc(tenant.name)}</span>`;

    const statusColors: Record<string, { bg: string; color: string }> = {
      paid:    { bg: '#d1fae5', color: '#065f46' },
      overdue: { bg: '#fee2e2', color: '#991b1b' },
    };
    const sc = statusColors[invoice.status] ?? { bg: '#fef3c7', color: '#92400e' };
    // El PDF de una factura emitida es fijo: no lleva el estado de cobro, que cambia después.
    const statusBadge = mark ? '' : `<span style="display:inline-block;padding:3px 10px;border-radius:20px;font-size:11px;font-weight:600;background:${sc.bg};color:${sc.color}">${esc((invoice.status ?? '').toUpperCase())}</span>`;

    const vars: Record<string, string> = {
      primary_color:    primary,
      secondary_color:  secondary,
      company_logo:     logoHtml,
      company_name:     tenant.name ?? '',
      company_address:  tenant.business_address ?? '',
      company_nif:      tenant.nif_cif ? `CIF/NIF: ${tenant.nif_cif}` : '',
      company_email:    tenant.email ?? '',
      company_phone:    tenant.phone ?? '',
      company_footer:   tenant.footer_text ?? `${tenant.name ?? ''} · ${tenant.email ?? ''}`,
      doc_type:         this.docType(invoice),
      invoice_number:   invoice.invoice_number ?? '',
      invoice_date:     this.docDate(invoice),
      invoice_due_date: invoice.due_date ? new Date(invoice.due_date).toLocaleDateString('es-ES') : '',
      invoice_status:   statusBadge,
      client_name:      invoice.client?.name ?? '',
      client_email:     invoice.client?.email ?? '',
      client_company:   invoice.client?.company ?? '',
      client_nif:       invoice.client?.nif_cif ? `CIF/NIF: ${invoice.client.nif_cif}` : '',
      client_address:   invoice.client?.address ?? '',
      items_html:       itemRows,
      subtotal:         this.fmt(invoice.subtotal, invoice.currency),
      tax_rate:         String(invoice.tax_rate ?? 0),
      tax_amount:       this.fmt(invoice.tax_amount, invoice.currency),
      discount_amount:  invoice.discount_amount > 0 ? this.fmt(invoice.discount_amount, invoice.currency) : '',
      total:            this.fmt(invoice.total, invoice.currency),
      notes:            [invoice.notes ?? '', this.fiscalNote(invoice)].filter(Boolean).join('\n'),
      payment_link:     '',
      // Veri*factu: bloque completo, o sus piezas para colocarlas a medida en la plantilla
      verifactu_block:  this.markHtml(mark),
      verifactu_qr:     mark ? `<img src="${mark.qr}" alt="QR tributario" style="width:35mm;height:35mm">` : '',
      verifactu_legend: mark?.legend ?? '',
      tax_breakdown_html: this.totalRows(invoice, hasTax),
    };

    // Sin IVA: se quitan de la plantilla la columna «IVA» y la línea de IVA de los totales.
    const tpl = hasTax ? template : template
      .replace(/<th[^>]*>\s*IVA\s*<\/th>/gi, '')
      .replace(/<tr[^>]*>(?:(?!<\/tr>)[\s\S])*\{\{tax_(?:rate|amount)\}\}(?:(?!<\/tr>)[\s\S])*<\/tr>/gi, '')
      .replace(/Base imponible/g, 'Subtotal');
    // Una plantilla propia que no coloca el QR lo lleva igualmente, al principio de la factura.
    const withMark = mark && !/\{\{verifactu_(block|qr)\}\}/.test(tpl) ? tpl.replace(/<body[^>]*>/i, m => `${m}{{verifactu_block}}`) : tpl;
    // Todo lo que no es HTML propio (los datos de la empresa, del cliente y del documento) entra escapado.
    const RAW = new Set(['primary_color', 'secondary_color', 'company_logo', 'invoice_status', 'items_html', 'verifactu_block', 'verifactu_qr', 'tax_breakdown_html']);
    return withMark.replace(/\{\{(\w+)\}\}/g, (_, key) => RAW.has(key) ? (vars[key] ?? '') : esc(vars[key]));
  }

  private buildHtml(invoice: any, tenant: any, mark?: VerifactuMark | null): string {
    const primary   = safeColor(tenant.primary_color, '#6366f1');
    const secondary = safeColor(tenant.secondary_color, '#1e293b');
    const items     = invoice.items ?? [];
    const hasTax    = this.hasTax(invoice);
    const itemRows  = items.map((i: any) => `
      <tr>
        <td style="text-align:left;vertical-align:top;white-space:pre-line">${esc(i.description)}</td>
        <td style="text-align:center;vertical-align:top">${esc(i.quantity)}</td>
        <td style="text-align:right;vertical-align:top">${this.fmt(i.unit_price, invoice.currency)}</td>
${hasTax ? `        <td style="text-align:right;vertical-align:top">${esc(i.tax_rate ?? invoice.tax_rate ?? 0)}%</td>
` : ''}        <td style="text-align:right;vertical-align:top">${this.fmt(i.subtotal, invoice.currency)}</td>
      </tr>`).join('');

    return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body { font-family: -apple-system, "Segoe UI", sans-serif; font-size: 13px; color: #1f2937; }
      .header { background: ${secondary}; color: white; padding: 24px 32px; display: flex; justify-content: space-between; align-items: flex-start; }
      .logo { font-size: 22px; font-weight: 700; }
      .doc-type { font-size: 28px; font-weight: 800; color: ${primary}; text-align: right; }
      .doc-number { font-size: 13px; color: rgba(255,255,255,.6); }
      .body { padding: 28px 32px; }
      .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-bottom: 28px; }
      .party h3 { font-size: 10px; text-transform: uppercase; letter-spacing: .06em; color: #9ca3af; margin-bottom: 6px; }
      .party p { line-height: 1.6; font-size: 13px; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 24px; }
      thead th { background: ${primary}; color: white; padding: 10px 12px; font-size: 11px; text-align: left; }
      tbody tr:nth-child(even) td { background: #f9fafb; }
      tbody td { padding: 9px 12px; border-bottom: 1px solid #f3f4f6; }
      .totals { display: flex; justify-content: flex-end; }
      .totals table { width: 280px; }
      .totals td { padding: 6px 12px; }
      .total-row td { font-weight: 700; font-size: 15px; color: ${primary}; border-top: 2px solid ${primary}; padding-top: 10px; }
      .footer { margin-top: 32px; padding-top: 16px; border-top: 1px solid #e5e7eb; font-size: 11px; color: #9ca3af; }
      .status-badge { display:inline-block; padding: 3px 10px; border-radius:20px; font-size:11px; font-weight:600;
        background:${invoice.status==='paid'?'#d1fae5':invoice.status==='overdue'?'#fee2e2':'#fef3c7'};
        color:${invoice.status==='paid'?'#065f46':invoice.status==='overdue'?'#991b1b':'#92400e'}; }
    </style></head><body>
    ${this.markHtml(mark)}
    <div class="header">
      <div>
        ${safeImageUrl(tenant.logo_url) ? `<img src="${esc(safeImageUrl(tenant.logo_url))}" style="max-height:50px;max-width:160px;object-fit:contain;margin-bottom:8px"><br>` : `<div class="logo">${esc(tenant.name)}</div>`}
        <div style="color:rgba(255,255,255,.6);font-size:12px;margin-top:6px">${esc(tenant.business_address)}</div>
        <div style="color:rgba(255,255,255,.6);font-size:12px">${tenant.nif_cif ? `CIF/NIF: ${esc(tenant.nif_cif)}` : ''}</div>
      </div>
      <div style="text-align:right">
        <div class="doc-type">${this.docType(invoice)}</div>
        <div class="doc-number">${esc(invoice.invoice_number)}</div>
        <div style="color:rgba(255,255,255,.6);font-size:12px;margin-top:4px">
          Fecha: ${this.docDate(invoice)}
          ${invoice.due_date ? `<br>Vencimiento: ${new Date(invoice.due_date).toLocaleDateString('es-ES')}` : ''}
        </div>
        ${mark ? '' : `<div style="margin-top:8px"><span class="status-badge">${esc(invoice.status?.toUpperCase())}</span></div>`}
      </div>
    </div>
    <div class="body">
      <div class="parties">
        <div class="party">
          <h3>De</h3>
          <p><strong>${esc(tenant.name)}</strong><br>${esc(tenant.email)}<br>${esc(tenant.phone)}</p>
        </div>
        <div class="party">
          <h3>Para</h3>
          <p><strong>${esc(invoice.client?.name)}</strong><br>${esc(invoice.client?.email)}<br>${invoice.client?.company ? `${esc(invoice.client.company)}<br>` : ''}${invoice.client?.nif_cif ? `CIF/NIF: ${esc(invoice.client.nif_cif)}` : ''}${mark && invoice.client?.address ? `<br>${esc(invoice.client.address)}` : ''}</p>
        </div>
      </div>
      <table>
        <thead><tr><th>Descripción</th><th style="text-align:center">Cant.</th><th style="text-align:right">Precio</th>${hasTax ? '<th style="text-align:right">IVA</th>' : ''}<th style="text-align:right">Subtotal</th></tr></thead>
        <tbody>${itemRows}</tbody>
      </table>
      <div class="totals"><table>
        ${this.totalRows(invoice, hasTax)}
        <tr class="total-row"><td>TOTAL</td><td style="text-align:right">${this.fmt(invoice.total, invoice.currency)}</td></tr>
      </table></div>
      ${invoice.notes ? `<p style="margin-top:20px;color:#6b7280;font-size:12px;white-space:pre-line"><strong>Notas:</strong> ${esc(invoice.notes)}</p>` : ''}
      ${this.fiscalNote(invoice) ? `<p style="margin-top:12px;color:#374151;font-size:12px">${this.fiscalNote(invoice)}</p>` : ''}
    </div>
    <div class="footer">${esc(tenant.footer_text ?? `${tenant.name} · ${tenant.email ?? ''} · ${tenant.nif_cif ? `CIF/NIF: ${tenant.nif_cif}` : ''}`)}</div>
    </body></html>`;
  }

  /** Bloque del QR tributario: arriba de la factura, con su título encima y la leyenda debajo, a 35 mm. */
  private markHtml(mark: VerifactuMark | null | undefined): string {
    if (!mark) return '';
    return `<div style="padding:14px 32px 10px;display:flex;align-items:center;gap:14px;background:#fff;color:#1f2937;font-family:-apple-system,'Segoe UI',sans-serif">
      <div style="text-align:center;width:35mm">
        <div style="font-size:11px;font-weight:600;margin-bottom:2px">QR tributario:</div>
        <img src="${mark.qr}" alt="QR tributario" style="width:35mm;height:35mm;display:block">
        <div style="font-size:11px;font-weight:700;margin-top:2px">VERI*FACTU</div>
      </div>
      <div style="font-size:13px;line-height:1.5">${mark.legend}</div>
    </div>`;
  }

  private docType(invoice: any): string {
    if (invoice.type !== 'invoice') return 'PRESUPUESTO';
    const kind = String(invoice.invoice_kind ?? '');
    return kind.startsWith('R') ? 'FACTURA RECTIFICATIVA' : kind === 'F2' ? 'FACTURA SIMPLIFICADA' : 'FACTURA';
  }

  /** Fecha del documento: la de emisión si está emitido (en la hora de la península), si no la de creación. */
  private docDate(invoice: any): string {
    return new Date(invoice.issued_at ?? invoice.created_at).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' });
  }

  /** Filas de totales. La factura emitida con Veri*factu lleva el descuento en la base y una fila por tipo de IVA. */
  private totalRows(invoice: any, hasTax: boolean): string {
    const row = (label: string, value: string) => `<tr><td>${label}</td><td style="text-align:right">${value}</td></tr>`;
    const f = (n: number) => this.fmt(n, invoice.currency);
    const lines: any[] | null = Array.isArray(invoice.tax_breakdown) && invoice.issued_at ? invoice.tax_breakdown : null;
    if (!lines) {
      return row('Subtotal', f(invoice.subtotal))
        + (hasTax ? row(`IVA (${esc(invoice.tax_rate)}%)`, f(invoice.tax_amount)) : '')
        + (invoice.discount_amount > 0 ? row('Descuento', `-${f(invoice.discount_amount)}`) : '');
    }
    const base = lines.reduce((a, l) => a + Number(l.base), 0);
    return (invoice.discount_amount > 0 ? row('Subtotal', f(invoice.subtotal)) + row('Descuento', `-${f(invoice.discount_amount)}`) : '')
      + row('Base imponible', f(base))
      + lines.map(l => row(`IVA ${esc(l.rate)}%${lines.length > 1 ? ` sobre ${f(Number(l.base))}` : ''}`, f(Number(l.amount)))).join('');
  }

  /** Menciones obligatorias: motivo de las líneas sin IVA y, en una rectificativa, qué rectifica (ya va en las notas). */
  private fiscalNote(invoice: any): string {
    const text = invoice.issued_at ? ZERO_TAX_TEXT[String(invoice.zero_tax_reason ?? '')] : '';
    const opDate = invoice.issued_at && invoice.operation_date ? `Fecha de la operación: ${new Date(`${invoice.operation_date}T12:00:00Z`).toLocaleDateString('es-ES')}.` : '';
    return [text, opDate].filter(Boolean).join(' ');
  }

  /** ¿El documento lleva IVA? Sin tipo ni cuota, no se muestra nada de IVA en el PDF. */
  private hasTax(invoice: any): boolean {
    return Number(invoice?.tax_rate) > 0 || Number(invoice?.tax_amount) > 0;
  }

  private fmt(n: number, currency = 'EUR') {
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency }).format(n ?? 0);
  }
}
