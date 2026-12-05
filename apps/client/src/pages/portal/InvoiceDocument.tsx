import { formatCurrency, formatDate } from '@/lib/utils';

/** Renderiza la factura con el mismo aspecto que el PDF */
export function InvoiceDocument({ invoice, company }: { invoice: any; company: any }) {
  const primary = company?.primary_color ?? '#7c3aed';
  const fmt = (n: number) => formatCurrency(n, invoice.currency);

  // Documento sin IVA (p. ej. emisor fuera de la UE): no se muestra ni la columna ni la línea.
  const hasTax = Number(invoice.tax_rate) > 0 || Number(invoice.tax_amount) > 0;

  // Factura emitida con Veri*factu: QR tributario, fecha de emisión y una línea por tipo de IVA.
  const mark: { qr: string; legend: string } | null = invoice.verifactu ?? null;
  const kind = String(invoice.invoice_kind ?? '');
  const docType = invoice.type === 'quote' ? 'PRESUPUESTO' : kind.startsWith('R') ? 'FACTURA RECTIFICATIVA' : kind === 'F2' ? 'FACTURA SIMPLIFICADA' : 'FACTURA';
  const breakdown: { rate: number; base: number; amount: number }[] | null = mark && Array.isArray(invoice.tax_breakdown) ? invoice.tax_breakdown : null;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
      {/* Cabecera de color */}
      <div className="h-2" style={{ background: primary }} />

      <div className="p-8">
        {mark && (
          <div className="flex items-center gap-4 mb-8">
            <div className="text-center shrink-0">
              <p className="text-xs font-semibold text-gray-700 mb-1">QR tributario:</p>
              <img src={mark.qr} alt="QR tributario" className="w-[132px] h-[132px]" />
              <p className="text-xs font-bold text-gray-800 mt-1">VERI*FACTU</p>
            </div>
            <p className="text-sm text-gray-700">{mark.legend}</p>
          </div>
        )}
        {/* Logo + datos empresa */}
        <div className="flex justify-between items-start mb-10">
          <div>
            {company?.logo_url && (
              <img src={company.logo_url} alt={company.name} className="h-14 object-contain mb-2 max-w-[180px]" />
            )}
            <h2 className="font-bold mb-3" style={{ color: primary, fontSize: company?.logo_url ? '14px' : '22px' }}>
              {company?.name}
            </h2>
            <div className="text-sm text-gray-500 space-y-0.5">
              {company?.nif_cif && <p>{company.nif_cif}</p>}
              {company?.business_address && <p>{company.business_address}</p>}
              {company?.email && <p>{company.email}</p>}
              {company?.phone && <p>{company.phone}</p>}
            </div>
          </div>
          <div className="text-right">
            <div className="inline-flex items-center px-4 py-1.5 rounded-full text-sm font-bold mb-3" style={{ background: primary + '18', color: primary }}>
              {docType}
            </div>
            <div className="space-y-1 text-sm">
              <p><span className="text-gray-400">Número:</span> <span className="font-bold text-gray-800 font-mono">{invoice.invoice_number}</span></p>
              <p><span className="text-gray-400">Fecha:</span> <span className="text-gray-700">{formatDate(invoice.issued_at ?? invoice.created_at)}</span></p>
              {invoice.due_date && <p><span className="text-gray-400">Vencimiento:</span> <span className="text-gray-700">{formatDate(invoice.due_date)}</span></p>}
            </div>
          </div>
        </div>

        {/* Datos cliente */}
        <div className="mb-8 p-4 bg-gray-50 rounded-xl">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Facturado a</p>
          <p className="font-bold text-gray-800">{invoice.client?.name}</p>
          {invoice.client?.nif_cif && <p className="text-sm text-gray-600">{invoice.client.nif_cif}</p>}
          {invoice.client?.address && <p className="text-sm text-gray-600">{invoice.client.address}</p>}
          {(invoice.client?.city || invoice.client?.postal_code) && (
            <p className="text-sm text-gray-600">
              {[invoice.client.postal_code, invoice.client.city].filter(Boolean).join(' ')}
            </p>
          )}
          {invoice.client?.email && <p className="text-sm text-gray-600">{invoice.client.email}</p>}
        </div>

        {/* Tabla de líneas */}
        <table className="w-full mb-6">
          <thead>
            <tr style={{ background: primary }}>
              <th className="text-left px-4 py-3 text-xs font-semibold text-white uppercase tracking-wide rounded-l-lg">Concepto</th>
              <th className="text-right px-4 py-3 text-xs font-semibold text-white uppercase tracking-wide w-20">Cant.</th>
              <th className="text-right px-4 py-3 text-xs font-semibold text-white uppercase tracking-wide w-28">Precio</th>
              {hasTax && <th className="text-right px-4 py-3 text-xs font-semibold text-white uppercase tracking-wide w-16">IVA</th>}
              <th className="text-right px-4 py-3 text-xs font-semibold text-white uppercase tracking-wide w-28 rounded-r-lg">Total</th>
            </tr>
          </thead>
          <tbody>
            {(invoice.items ?? []).map((item: any, i: number) => (
              <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}>
                <td className="px-4 py-3 text-sm text-gray-700 whitespace-pre-line">{item.description}</td>
                <td className="px-4 py-3 text-sm text-right text-gray-600">{item.quantity}</td>
                <td className="px-4 py-3 text-sm text-right font-mono text-gray-600">{fmt(item.unit_price)}</td>
                {hasTax && <td className="px-4 py-3 text-sm text-right text-gray-600">{item.tax_rate ?? invoice.tax_rate ?? 0}%</td>}
                <td className="px-4 py-3 text-sm text-right font-mono font-semibold text-gray-800">
                  {fmt(item.subtotal ?? item.quantity * item.unit_price)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totales */}
        <div className="flex justify-end mb-8">
          <div className="w-64 space-y-2 text-sm">
            <div className="flex justify-between text-gray-600 py-1">
              <span>Subtotal</span><span className="font-mono">{fmt(invoice.subtotal)}</span>
            </div>
            {!breakdown && invoice.tax_amount > 0 && (
              <div className="flex justify-between text-gray-600 py-1">
                <span>IVA ({invoice.tax_rate}%)</span><span className="font-mono">{fmt(invoice.tax_amount)}</span>
              </div>
            )}
            {invoice.discount_amount > 0 && (
              <div className="flex justify-between text-gray-600 py-1">
                <span>Descuento</span><span className="font-mono">-{fmt(invoice.discount_amount)}</span>
              </div>
            )}
            {breakdown && (
              <>
                <div className="flex justify-between text-gray-600 py-1">
                  <span>Base imponible</span><span className="font-mono">{fmt(breakdown.reduce((a, l) => a + Number(l.base), 0))}</span>
                </div>
                {breakdown.map(l => (
                  <div key={l.rate} className="flex justify-between text-gray-600 py-1">
                    <span>IVA {l.rate}%{breakdown.length > 1 ? ` sobre ${fmt(Number(l.base))}` : ''}</span><span className="font-mono">{fmt(Number(l.amount))}</span>
                  </div>
                ))}
              </>
            )}
            <div className="flex justify-between font-bold text-base py-2 border-t-2 border-gray-200 mt-1"
              style={{ color: primary }}>
              <span>TOTAL</span><span className="font-mono">{fmt(invoice.total)}</span>
            </div>
          </div>
        </div>

        {/* Notas */}
        {invoice.notes && (
          <div className="border-t border-gray-100 pt-6">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Notas</p>
            <p className="text-sm text-gray-600 whitespace-pre-line">{invoice.notes}</p>
          </div>
        )}
        {invoice.terms && (
          <div className="border-t border-gray-100 pt-4 mt-4">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Términos y condiciones</p>
            <p className="text-sm text-gray-500 whitespace-pre-line">{invoice.terms}</p>
          </div>
        )}

        {/* Footer */}
        {company?.footer_text && (
          <div className="mt-8 pt-4 border-t border-gray-100 text-center text-xs text-gray-400">
            {company.footer_text}
          </div>
        )}
      </div>
    </div>
  );
}
