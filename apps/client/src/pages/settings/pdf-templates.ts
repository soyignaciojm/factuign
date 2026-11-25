export interface PdfTemplate {
  id: string;
  name: string;
  description: string;
  html: string;
}

export const SAMPLE_INVOICE: Record<string, string> = {
  primary_color:    '#6366f1',
  secondary_color:  '#1e293b',
  company_logo:     '<span style="font-size:22px;font-weight:800;color:{{primary_color}}">Mi Empresa</span>',
  company_name:     'Mi Empresa S.L.',
  company_address:  'Calle Mayor 1, Madrid 28001, España',
  company_nif:      'CIF/NIF: B12345678',
  company_email:    'info@miempresa.com',
  company_phone:    '+34 91 000 0000',
  company_footer:   'Mi Empresa S.L. · info@miempresa.com · CIF: B12345678',
  doc_type:         'FACTURA',
  invoice_number:   'FAC-2026-0001',
  invoice_date:     '23/06/2026',
  invoice_due_date: '23/07/2026',
  invoice_status:   '<span style="display:inline-block;padding:3px 10px;border-radius:20px;font-size:11px;font-weight:600;background:#fef3c7;color:#92400e">EMITIDA</span>',
  client_name:      'Cliente Ejemplo S.A.',
  client_email:     'cliente@ejemplo.com',
  client_company:   'Cliente Ejemplo S.A.',
  client_nif:       'CIF/NIF: A87654321',
  client_address:   'Av. Principal 10, Barcelona 08001',
  items_html:       `
    <tr><td>Consultoría estratégica</td><td style="text-align:center">10</td><td style="text-align:right">150,00€</td><td style="text-align:right">21%</td><td style="text-align:right">1.500,00€</td></tr>
    <tr><td>Desarrollo de software</td><td style="text-align:center">5</td><td style="text-align:right">200,00€</td><td style="text-align:right">21%</td><td style="text-align:right">1.000,00€</td></tr>`,
  subtotal:         '2.500,00€',
  tax_rate:         '21',
  tax_amount:       '525,00€',
  discount_amount:  '',
  total:            '3.025,00€',
  notes:            'Gracias por confiar en nosotros.',
  payment_link:     '',
};

export function renderTemplate(html: string, vars: Record<string, string>): string {
  return html.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? '');
}

// ── Plantilla 1: Limpia ────────────────────────────────────────
const LIMPIA = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,"Segoe UI",sans-serif;font-size:12px;color:#374151}
.wrap{padding:40px}
.header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:24px;padding-bottom:20px;border-bottom:3px solid {{primary_color}}}
.company-right{text-align:right}
.company-name{font-size:16px;font-weight:700;color:{{primary_color}};margin-bottom:4px}
.company-detail{font-size:11px;color:#6b7280;line-height:1.7}
.meta{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:28px}
.client-label{font-size:9px;text-transform:uppercase;letter-spacing:.08em;color:#9ca3af;margin-bottom:6px;font-weight:600}
.client-name{font-size:14px;font-weight:700;margin-bottom:4px}
.client-detail{font-size:11px;color:#6b7280;line-height:1.7}
.doc-box{text-align:right}
.doc-type{font-size:26px;font-weight:900;color:{{primary_color}};letter-spacing:-.5px}
.doc-number{font-size:12px;font-weight:600;margin:3px 0;color:#374151}
.doc-date{font-size:11px;color:#6b7280;line-height:1.8}
table{width:100%;border-collapse:collapse;margin-bottom:20px}
thead th{background:{{primary_color}};color:white;padding:9px 12px;font-size:11px;font-weight:600;text-align:left}
thead th:not(:first-child){text-align:right}
tbody td{padding:9px 12px;border-bottom:1px solid #f3f4f6;font-size:12px}
tbody td:not(:first-child){text-align:right}
tbody tr:nth-child(even) td{background:#fafafa}
.totals{display:flex;justify-content:flex-end}
.tt{width:260px}
.tt td{padding:5px 12px;font-size:12px}
.tt td:last-child{text-align:right}
.tt .tr td{font-weight:700;font-size:14px;color:{{primary_color}};border-top:2px solid {{primary_color}};padding-top:8px}
.notes{margin-top:20px;font-size:11px;color:#6b7280;font-style:italic}
.footer{margin-top:36px;padding-top:12px;border-top:1px solid #e5e7eb;font-size:10px;color:#9ca3af;text-align:center}
</style></head><body><div class="wrap">
<div class="header">
  <div>{{company_logo}}</div>
  <div class="company-right">
    <div class="company-name">{{company_name}}</div>
    <div class="company-detail">{{company_nif}}<br>{{company_address}}<br>{{company_email}}<br>{{company_phone}}</div>
  </div>
</div>
<div class="meta">
  <div>
    <div class="client-label">Facturar a</div>
    <div class="client-name">{{client_name}}</div>
    <div class="client-detail">{{client_nif}}<br>{{client_address}}<br>{{client_email}}</div>
  </div>
  <div class="doc-box">
    <div class="doc-type">{{doc_type}}</div>
    <div class="doc-number">{{invoice_number}}</div>
    <div class="doc-date">Fecha: {{invoice_date}}<br>Vencimiento: {{invoice_due_date}}</div>
    <div style="margin-top:6px">{{invoice_status}}</div>
  </div>
</div>
<table>
  <thead><tr><th>Descripción</th><th>Cant.</th><th>Precio</th><th>IVA</th><th>Subtotal</th></tr></thead>
  <tbody>{{items_html}}</tbody>
</table>
<div class="totals"><table class="tt">
  <tr><td>Base imponible</td><td>{{subtotal}}</td></tr>
  <tr><td>IVA ({{tax_rate}}%)</td><td>{{tax_amount}}</td></tr>
  <tr class="tr"><td>TOTAL</td><td>{{total}}</td></tr>
</table></div>
<p class="notes">{{notes}}</p>
</div>
<div class="footer">{{company_footer}}</div>
</body></html>`;

// ── Plantilla 2: Clásica ───────────────────────────────────────
const CLASICA = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,"Segoe UI",sans-serif;font-size:13px;color:#1f2937}
.header{background:{{secondary_color}};color:white;padding:24px 32px;display:flex;justify-content:space-between;align-items:flex-start}
.logo{font-size:22px;font-weight:700}
.doc-type{font-size:28px;font-weight:800;color:{{primary_color}};text-align:right}
.doc-number{font-size:13px;color:rgba(255,255,255,.6)}
.body{padding:28px 32px}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-bottom:28px}
.party h3{font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:#9ca3af;margin-bottom:6px}
.party p{line-height:1.6;font-size:13px}
table{width:100%;border-collapse:collapse;margin-bottom:24px}
thead th{background:{{primary_color}};color:white;padding:10px 12px;font-size:11px;text-align:left}
tbody tr:nth-child(even) td{background:#f9fafb}
tbody td{padding:9px 12px;border-bottom:1px solid #f3f4f6}
.totals{display:flex;justify-content:flex-end}
.tt{width:280px}
.tt td{padding:6px 12px}
.tr td{font-weight:700;font-size:15px;color:{{primary_color}};border-top:2px solid {{primary_color}};padding-top:10px}
.footer{margin:32px 32px 0;padding-top:16px;border-top:1px solid #e5e7eb;font-size:11px;color:#9ca3af}
</style></head><body>
<div class="header">
  <div>
    {{company_logo}}
    <div style="color:rgba(255,255,255,.6);font-size:12px;margin-top:6px">{{company_address}}</div>
    <div style="color:rgba(255,255,255,.6);font-size:12px">{{company_nif}}</div>
  </div>
  <div style="text-align:right">
    <div class="doc-type">{{doc_type}}</div>
    <div class="doc-number">{{invoice_number}}</div>
    <div style="color:rgba(255,255,255,.6);font-size:12px;margin-top:4px">Fecha: {{invoice_date}}<br>Vencimiento: {{invoice_due_date}}</div>
    <div style="margin-top:8px">{{invoice_status}}</div>
  </div>
</div>
<div class="body">
  <div class="parties">
    <div class="party"><h3>De</h3><p><strong>{{company_name}}</strong><br>{{company_email}}<br>{{company_phone}}</p></div>
    <div class="party"><h3>Para</h3><p><strong>{{client_name}}</strong><br>{{client_email}}<br>{{client_company}}<br>{{client_nif}}</p></div>
  </div>
  <table>
    <thead><tr><th>Descripción</th><th style="text-align:center">Cant.</th><th style="text-align:right">Precio</th><th style="text-align:right">IVA</th><th style="text-align:right">Subtotal</th></tr></thead>
    <tbody>{{items_html}}</tbody>
  </table>
  <div class="totals"><table class="tt">
    <tr><td>Subtotal</td><td style="text-align:right">{{subtotal}}</td></tr>
    <tr><td>IVA ({{tax_rate}}%)</td><td style="text-align:right">{{tax_amount}}</td></tr>
    <tr class="tr"><td>TOTAL</td><td style="text-align:right">{{total}}</td></tr>
  </table></div>
  <p style="margin-top:20px;color:#6b7280;font-size:12px">{{notes}}</p>
</div>
<div class="footer">{{company_footer}}</div>
</body></html>`;

// ── Plantilla 3: Ejecutiva ─────────────────────────────────────
const EJECUTIVA = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,"Segoe UI",sans-serif;font-size:12px;color:#1f2937}
.accent{height:6px;background:linear-gradient(90deg,{{primary_color}},{{secondary_color}})}
.wrap{padding:32px 40px}
.header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:32px}
.left-header{}
.logo-area{margin-bottom:12px}
.address-block{font-size:11px;color:#6b7280;line-height:1.7}
.right-header{text-align:right}
.doc-badge{display:inline-block;background:{{primary_color}};color:white;font-size:11px;font-weight:700;letter-spacing:.06em;padding:4px 12px;border-radius:4px;margin-bottom:8px}
.doc-number{font-size:18px;font-weight:800;color:#111827;margin-bottom:8px}
.doc-dates{font-size:11px;color:#6b7280;line-height:1.8}
.divider{border:none;border-top:1px solid #e5e7eb;margin-bottom:24px}
.client-section{background:#f9fafb;border-left:3px solid {{primary_color}};padding:14px 16px;margin-bottom:28px;border-radius:0 6px 6px 0}
.client-label{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.1em;color:{{primary_color}};margin-bottom:6px}
.client-name{font-size:14px;font-weight:700;margin-bottom:3px}
.client-detail{font-size:11px;color:#6b7280;line-height:1.6}
table{width:100%;border-collapse:collapse;margin-bottom:20px}
thead th{border-bottom:2px solid {{primary_color}};padding:8px 12px;font-size:11px;font-weight:700;color:{{primary_color}};text-align:left;text-transform:uppercase;letter-spacing:.04em}
thead th:not(:first-child){text-align:right}
tbody td{padding:10px 12px;border-bottom:1px solid #f3f4f6;font-size:12px}
tbody td:not(:first-child){text-align:right}
.totals{display:flex;justify-content:flex-end}
.tt{width:280px;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden}
.tt td{padding:8px 16px;font-size:12px}
.tt td:last-child{text-align:right}
.tt tr:nth-child(odd) td{background:#f9fafb}
.tr td{font-weight:700;font-size:15px;color:white;background:{{primary_color}}!important;padding-top:10px}
.notes{margin-top:20px;padding:12px 16px;background:#fffbeb;border-left:3px solid #fbbf24;font-size:11px;color:#92400e;border-radius:0 4px 4px 0}
.footer{margin-top:32px;padding-top:12px;border-top:1px solid #e5e7eb;font-size:10px;color:#9ca3af;display:flex;justify-content:space-between}
</style></head><body>
<div class="accent"></div>
<div class="wrap">
  <div class="header">
    <div class="left-header">
      <div class="logo-area">{{company_logo}}</div>
      <div class="address-block">{{company_address}}<br>{{company_nif}}<br>{{company_email}} · {{company_phone}}</div>
    </div>
    <div class="right-header">
      <div class="doc-badge">{{doc_type}}</div>
      <div class="doc-number">{{invoice_number}}</div>
      <div class="doc-dates">Fecha: {{invoice_date}}<br>Vencimiento: {{invoice_due_date}}</div>
      <div style="margin-top:8px">{{invoice_status}}</div>
    </div>
  </div>
  <hr class="divider">
  <div class="client-section">
    <div class="client-label">Facturar a</div>
    <div class="client-name">{{client_name}}</div>
    <div class="client-detail">{{client_nif}} · {{client_email}}<br>{{client_address}}</div>
  </div>
  <table>
    <thead><tr><th>Descripción</th><th>Cant.</th><th>Precio</th><th>IVA</th><th>Subtotal</th></tr></thead>
    <tbody>{{items_html}}</tbody>
  </table>
  <div class="totals"><table class="tt">
    <tr><td>Base imponible</td><td>{{subtotal}}</td></tr>
    <tr><td>IVA ({{tax_rate}}%)</td><td>{{tax_amount}}</td></tr>
    <tr class="tr"><td>TOTAL</td><td>{{total}}</td></tr>
  </table></div>
  {{notes}}
</div>
<div class="footer"><span>{{company_footer}}</span><span>{{invoice_number}}</span></div>
</body></html>`;

export const PDF_TEMPLATES: PdfTemplate[] = [
  { id: 'limpia',    name: 'Limpia',    description: 'Logo y empresa en cabecera blanca, línea de color. Estilo profesional y ligero.',   html: LIMPIA    },
  { id: 'clasica',   name: 'Clásica',   description: 'Cabecera con color sólido oscuro. Contraste fuerte entre cabecera y contenido.',    html: CLASICA   },
  { id: 'ejecutiva', name: 'Ejecutiva', description: 'Banda de color superior, cliente destacado con franja lateral, totales en caja.',    html: EJECUTIVA },
];
