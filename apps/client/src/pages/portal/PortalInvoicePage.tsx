import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { loadStripe } from '@stripe/stripe-js';
import { Elements, PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js';
import { formatCurrency } from '@/lib/utils';
import { PortalLayout } from './PortalLayout';
import { InvoiceDocument } from './InvoiceDocument';

async function apiFetch(path: string, options?: RequestInit) {
  const res = await fetch(`/v1${path}`, options);
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

const STATUS_STYLE: Record<string, string> = {
  paid:            'bg-emerald-100 text-emerald-700',
  sent:            'bg-blue-100 text-blue-700',
  viewed:          'bg-blue-100 text-blue-700',
  overdue:         'bg-red-100 text-red-700',
  partially_paid:  'bg-amber-100 text-amber-700',
  refunded:        'bg-gray-100 text-gray-500',
};
const STATUS_LABEL: Record<string, string> = {
  paid: 'Pagada', sent: 'Enviada', viewed: 'Vista', overdue: 'Vencida',
  partially_paid: 'Pago parcial', draft: 'Borrador', refunded: 'Rectificada',
};

// ── Formulario Stripe embebido ────────────────────────────────────────────────

function PayForm({ invoiceId, clientId, total, currency, onPaid }: {
  invoiceId: string; clientId?: string; total: number; currency: string; onPaid: () => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const returnUrl = clientId
    ? `${window.location.origin}/portal/c/${clientId}/invoice/${invoiceId}?paid=1`
    : `${window.location.origin}/portal/i/${invoiceId}?paid=1`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) return;
    setLoading(true);
    setError(null);
    const { error: err } = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: returnUrl },
      redirect: 'if_required',
    });
    if (err) { setError(err.message ?? 'Error al procesar el pago'); setLoading(false); }
    else onPaid();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <PaymentElement options={{ layout: 'tabs' }} />
      {error && <p className="text-red-500 text-xs mt-1">{error}</p>}
      <button type="submit" disabled={!stripe || loading}
        className="w-full py-3 rounded-xl font-semibold text-white text-sm disabled:opacity-50"
        style={{ background: 'var(--portal-primary, #7c3aed)' }}>
        {loading ? 'Procesando…' : `Pagar ${formatCurrency(total, currency)}`}
      </button>
    </form>
  );
}

// ── Página ────────────────────────────────────────────────────────────────────

export default function PortalInvoicePage() {
  const { invoiceId, clientId } = useParams<{ invoiceId: string; clientId?: string }>();

  const [data, setData]         = useState<{ invoice: any; company: any } | null>(null);
  const [loading, setLoading]   = useState(true);
  const [fetchErr, setFetchErr] = useState<string | null>(null);

  const [stripePromise, setStripePromise] = useState<ReturnType<typeof loadStripe> | null>(null);
  const [clientSecret, setClientSecret]   = useState<string | null>(null);
  const [payLoading, setPayLoading]       = useState(false);
  const [payError, setPayError]           = useState<string | null>(null);
  const [paid, setPaid] = useState(new URLSearchParams(window.location.search).get('paid') === '1');
  const [pdfLoading, setPdfLoading] = useState(false);
  const [payMeta, setPayMeta] = useState<{ phase_label?: string; phase_amount?: number } | null>(null);

  const apiBase = clientId
    ? `/portal/c/${clientId}/invoice/${invoiceId}`
    : `/portal/i/${invoiceId}`;

  useEffect(() => {
    if (!invoiceId) return;
    apiFetch(apiBase)
      .then(setData)
      .catch(() => setFetchErr('No se pudo cargar la factura.'))
      .finally(() => setLoading(false));
  }, [apiBase]);

  // Aplicar color primario del tenant a variable CSS local
  useEffect(() => {
    if (data?.company?.primary_color) {
      document.documentElement.style.setProperty('--portal-primary', data.company.primary_color);
    }
  }, [data]);

  const initPayment = async () => {
    if (payLoading || !invoiceId) return;
    setPayLoading(true); setPayError(null);
    try {
      const res = await apiFetch(`${apiBase}/pay`, { method: 'POST' });
      setPayMeta({ phase_label: res.phase_label, phase_amount: res.phase_amount });
      setStripePromise(loadStripe(res.publishable_key));
      setClientSecret(res.client_secret);
    } catch (e: any) {
      // El servidor dice el motivo (p. ej. factura sin emitir): se enseña tal cual.
      let why = '';
      try { why = String(JSON.parse(e?.message ?? '')?.message ?? ''); } catch { /* sin detalle */ }
      setPayError(why && why.length < 160 ? why : 'No se pudo iniciar el pago. Inténtalo de nuevo.');
    }
    finally { setPayLoading(false); }
  };

  const downloadPdf = async () => {
    if (pdfLoading || !invoiceId) return;
    setPdfLoading(true);
    try {
      const { url } = await apiFetch(`${apiBase}/pdf`);
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.download = `${data?.invoice?.invoice_number ?? 'factura'}.pdf`;
      a.click();
    } catch { alert('No se pudo generar el PDF. Inténtalo de nuevo.'); }
    finally { setPdfLoading(false); }
  };

  const handlePrint = () => window.print();

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="w-8 h-8 border-2 border-gray-200 border-t-purple-500 rounded-full animate-spin" />
    </div>
  );

  if (fetchErr || !data) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <p className="text-gray-500 text-sm">{fetchErr ?? 'Factura no encontrada'}</p>
    </div>
  );

  const { invoice, company } = data;
  const isPaid        = paid || invoice.status === 'paid';
  const isCreditNote  = invoice.total < 0 || invoice.invoice_number?.startsWith('R-');
  const isRefunded    = invoice.status === 'refunded';
  const isSplit       = invoice.payment_plan === 'split_50_50';
  const isDepositPaid = isSplit && invoice.status === 'partially_paid';
  // Solo se cobra una factura emitida (lo mismo que comprueba el servidor).
  const canPay        = ['sent', 'viewed', 'overdue', 'partially_paid'].includes(invoice.status);
  const primary = company?.primary_color ?? '#7c3aed';
  const resolvedClientId = clientId ?? invoice.client?.id;

  // Metadatos de fase devueltos por el endpoint de pago
  return (
    <PortalLayout company={company} clientId={resolvedClientId}>
      <div className="max-w-6xl mx-auto px-4 py-8 flex flex-col lg:flex-row gap-6 items-start">

        {/* ── Factura ── */}
        <div className="flex-1 min-w-0">
          {/* Barra de acciones */}
          <div className="flex items-center gap-2 mb-4 print:hidden">
            {resolvedClientId && (
              <Link to={`/portal/c/${resolvedClientId}`}
                className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1">
                ← Mis facturas
              </Link>
            )}
            <div className="ml-auto flex gap-2">
              <button onClick={downloadPdf} disabled={pdfLoading}
                className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-50 transition-colors">
                {pdfLoading ? '…' : (
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/>
                  </svg>
                )}
                Descargar PDF
              </button>
              <button onClick={handlePrint}
                className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"/>
                </svg>
                Imprimir
              </button>
            </div>
          </div>

          <InvoiceDocument invoice={invoice} company={company} />
        </div>

        {/* ── Panel derecho ── */}
        <div className="w-full lg:w-72 space-y-4 lg:sticky lg:top-20 print:hidden">
          {/* Estado */}
          <div className="bg-white rounded-2xl border border-gray-100 p-5">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Estado</p>
            <span className={`inline-flex px-3 py-1 rounded-full text-sm font-semibold ${STATUS_STYLE[invoice.status] ?? 'bg-gray-100 text-gray-700'}`}>
              {STATUS_LABEL[invoice.status] ?? invoice.status}
            </span>
          </div>

          {/* Pago */}
          {isCreditNote ? (
            <div className="bg-white rounded-2xl border border-gray-200 p-5">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Factura rectificativa</p>
              <p className="text-2xl font-bold mb-3" style={{ color: primary }}>
                {formatCurrency(invoice.total, invoice.currency)}
              </p>
              <p className="text-xs text-gray-500 leading-relaxed">
                Este documento cancela o corrige la factura original indicada en las notas. No requiere ningún pago.
              </p>
            </div>
          ) : isRefunded ? (
            <div className="bg-white rounded-2xl border border-gray-100 p-5">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Estado</p>
              <span className="inline-flex px-3 py-1 rounded-full text-sm font-semibold bg-gray-100 text-gray-500 mb-3">
                Rectificada
              </span>
              <p className="text-xs text-gray-500 leading-relaxed">
                Esta factura ha sido anulada mediante una factura rectificativa. No es necesario realizar ningún pago.
              </p>
            </div>
          ) : isPaid ? (
            <div className="bg-white rounded-2xl border border-emerald-200 p-5 text-center">
              <div className="w-12 h-12 rounded-full bg-emerald-100 flex items-center justify-center mx-auto mb-3">
                <svg className="w-6 h-6 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7"/>
                </svg>
              </div>
              <p className="font-bold text-emerald-800">¡Pago recibido!</p>
              <p className="text-xs text-emerald-600 mt-1">Gracias por tu pago.</p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-gray-100 p-5">
              {/* Plan de pago 50/50 */}
              {isSplit && (
                <div className="mb-4 p-3 bg-blue-50 rounded-xl border border-blue-100">
                  <p className="text-xs font-semibold text-blue-700 mb-2">Plan de pago en 2 plazos</p>
                  <div className="flex items-center gap-2 text-xs mb-1">
                    <span className={`w-4 h-4 rounded-full flex items-center justify-center text-white text-xs font-bold ${isDepositPaid || isPaid ? 'bg-emerald-500' : 'bg-blue-500'}`}>
                      {isDepositPaid || isPaid ? '✓' : '1'}
                    </span>
                    <span className={isDepositPaid || isPaid ? 'text-emerald-700 line-through' : 'text-gray-700'}>
                      50% a la firma — {formatCurrency(invoice.total / 2, invoice.currency)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className={`w-4 h-4 rounded-full flex items-center justify-center text-white text-xs font-bold ${isPaid ? 'bg-emerald-500' : 'bg-gray-300'}`}>
                      {isPaid ? '✓' : '2'}
                    </span>
                    <span className={isPaid ? 'text-emerald-700 line-through' : 'text-gray-500'}>
                      50% a la entrega — {formatCurrency(invoice.total / 2, invoice.currency)}
                    </span>
                  </div>
                </div>
              )}

              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">
                {isDepositPaid ? 'Saldo pendiente (2º pago)' : 'Pendiente de pago'}
              </p>
              <p className="text-2xl font-bold mb-4" style={{ color: primary }}>
                {formatCurrency(isSplit ? invoice.total / 2 : invoice.total, invoice.currency)}
              </p>

              {clientSecret && stripePromise ? (
                <Elements stripe={stripePromise} options={{
                  clientSecret,
                  appearance: { theme: 'stripe', variables: { colorPrimary: primary, borderRadius: '8px' } },
                }}>
                  <PayForm invoiceId={invoiceId!} clientId={clientId}
                    total={payMeta?.phase_amount ?? (isSplit ? invoice.total / 2 : invoice.total)}
                    currency={invoice.currency} onPaid={() => {
                      if (isSplit && !isDepositPaid) {
                        // Primer pago — recargar para mostrar segundo pago
                        window.location.reload();
                      } else {
                        setPaid(true);
                      }
                    }} />
                </Elements>
              ) : !canPay ? (
                <p className="text-sm text-gray-600 bg-gray-50 border border-gray-200 rounded-xl px-4 py-3">
                  {invoice.status === 'draft'
                    ? 'Esta factura todavía no está emitida. Podrás pagarla en cuanto la recibas.'
                    : 'Esta factura no se puede pagar en este momento.'}
                </p>
              ) : (
                <>
                  <button onClick={initPayment} disabled={payLoading}
                    className="w-full py-3 rounded-xl font-semibold text-white text-sm disabled:opacity-60 transition-opacity"
                    style={{ background: primary }}>
                    {payLoading ? 'Cargando…' : isDepositPaid ? 'Pagar saldo final (50%)' : isSplit ? 'Pagar inicio (50%)' : 'Pagar con tarjeta'}
                  </button>
                  {payError && <p className="text-red-500 text-xs mt-2">{payError}</p>}
                </>
              )}

              <div className="flex items-center justify-center gap-1 mt-3">
                <svg className="w-3 h-3 text-gray-400" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clipRule="evenodd"/>
                </svg>
                <span className="text-xs text-gray-400">Pago seguro con Stripe</span>
              </div>
            </div>
          )}

          {/* Contacto */}
          <div className="bg-white rounded-2xl border border-gray-100 p-5 text-sm">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Contacto</p>
            <p className="font-semibold text-gray-700">{company?.name}</p>
            {company?.email && <p className="text-gray-500 text-xs mt-0.5">{company.email}</p>}
            {company?.phone && <p className="text-gray-500 text-xs">{company.phone}</p>}
          </div>
        </div>
      </div>
    </PortalLayout>
  );
}
