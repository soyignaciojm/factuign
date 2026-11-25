import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { formatCurrency, formatDate } from '@/lib/utils';
import { PortalLayout } from './PortalLayout';
import { InvoiceDocument } from './InvoiceDocument';

async function apiFetch(path: string, options?: RequestInit) {
  const res = await fetch(`/v1${path}`, options);
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

function AcceptModal({ quote, company, onAccept, onClose }: {
  quote: any; company: any; onAccept: () => void; onClose: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [checked, setChecked] = useState(false);
  const now = new Date().toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'medium' });

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-2xl">
        <h3 className="text-lg font-bold text-gray-900 mb-1">Confirmar aceptación</h3>
        <p className="text-sm text-gray-500 mb-4">
          Al aceptar el presupuesto <strong>{quote.invoice_number}</strong> por{' '}
          <strong>{formatCurrency(quote.total, quote.currency)}</strong>, quedará registrado como firma digital.
        </p>

        <div className="bg-gray-50 rounded-xl p-4 mb-4 text-xs space-y-2 border border-gray-200">
          <p className="font-semibold text-gray-600 uppercase tracking-wide text-xs mb-2">Datos de la firma</p>
          <div className="flex gap-2"><span className="text-gray-400 w-20">Nombre:</span><span className="font-medium text-gray-800">{quote.client?.name}</span></div>
          <div className="flex gap-2"><span className="text-gray-400 w-20">Fecha:</span><span className="text-gray-700">{now}</span></div>
          <div className="flex gap-2"><span className="text-gray-400 w-20">Empresa:</span><span className="text-gray-700">{company?.name}</span></div>
          <div className="flex gap-2"><span className="text-gray-400 w-20">Presupuesto:</span><span className="font-mono text-gray-700">{quote.invoice_number}</span></div>
        </div>

        <label className="flex items-start gap-3 cursor-pointer mb-5">
          <input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded"/>
          <span className="text-xs text-gray-600 leading-relaxed">
            He revisado el presupuesto y acepto las condiciones. Entiendo que esta confirmación tiene validez legal como firma electrónica y queda registrada con mi IP, nombre y timestamp.
          </span>
        </label>

        <div className="flex gap-3">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm text-gray-600 hover:bg-gray-50">
            Cancelar
          </button>
          <button
            disabled={!checked || loading}
            onClick={async () => {
              setLoading(true);
              try { await onAccept(); } catch {}
              setLoading(false);
            }}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-50 transition-opacity"
            style={{ background: company?.primary_color ?? '#7c3aed' }}
          >
            {loading ? 'Procesando…' : 'Confirmar aceptación'}
          </button>
        </div>
      </div>
    </div>
  );
}

function AcceptanceCertificate({ data, primary }: { data: any; primary: string }) {
  return (
    <div className="bg-white rounded-2xl border-2 p-6" style={{ borderColor: primary }}>
      <div className="flex items-center gap-3 mb-4">
        <div className="w-10 h-10 rounded-full flex items-center justify-center" style={{ background: primary }}>
          <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7"/>
          </svg>
        </div>
        <div>
          <p className="font-bold text-gray-900">Presupuesto aceptado</p>
          <p className="text-xs text-gray-500">Firma digital registrada</p>
        </div>
      </div>
      <div className="bg-gray-50 rounded-xl p-4 text-xs space-y-2 border border-gray-100">
        <p className="font-semibold text-gray-500 uppercase tracking-wide mb-2">Certificado de aceptación</p>
        <div className="flex gap-2"><span className="text-gray-400 w-24">Aceptado por:</span><span className="font-medium text-gray-800">{data.accepted_by}</span></div>
        <div className="flex gap-2"><span className="text-gray-400 w-24">Fecha y hora:</span><span className="text-gray-700">{new Date(data.accepted_at).toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'medium' })}</span></div>
        <div className="flex gap-2"><span className="text-gray-400 w-24">IP registrada:</span><span className="font-mono text-gray-600">{data.accepted_ip}</span></div>
        <div className="flex gap-2"><span className="text-gray-400 w-24">Presupuesto:</span><span className="font-mono text-gray-700">{data.invoice_number}</span></div>
      </div>
      <p className="text-xs text-gray-400 mt-3 text-center">
        El proveedor recibirá una notificación con estos datos de aceptación.
      </p>
    </div>
  );
}

export default function PortalQuotePage() {
  const { clientId, quoteId } = useParams<{ clientId: string; quoteId: string }>();

  const [data, setData]         = useState<{ quote: any; company: any; report: any } | null>(null);
  const [loading, setLoading]   = useState(true);
  const [fetchErr, setFetchErr] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [acceptance, setAcceptance] = useState<any>(null);
  const [pdfLoading, setPdfLoading] = useState(false);

  const apiBase = `/portal/c/${clientId}/quote/${quoteId}`;

  useEffect(() => {
    if (!quoteId) return;
    apiFetch(apiBase)
      .then(setData)
      .catch(() => setFetchErr('No se pudo cargar el presupuesto.'))
      .finally(() => setLoading(false));
  }, [apiBase]);

  useEffect(() => {
    if (data?.company?.primary_color) {
      document.documentElement.style.setProperty('--portal-primary', data.company.primary_color);
    }
  }, [data]);

  const [acceptError, setAcceptError] = useState<string | null>(null);

  const handleAccept = async () => {
    setAcceptError(null);
    try {
      const res = await apiFetch(`${apiBase}/accept`, { method: 'POST' });
      setAcceptance(res);
      setShowModal(false);
      setData(d => d ? { ...d, quote: { ...d.quote, status: 'accepted', ...res } } : d);
    } catch (e: any) {
      let msg = 'Error al procesar la aceptación.';
      try { msg = JSON.parse(e.message)?.message ?? msg; } catch {}
      setAcceptError(msg);
      throw e;
    }
  };

  const downloadPdf = async () => {
    if (pdfLoading) return;
    setPdfLoading(true);
    try {
      const { url } = await apiFetch(`${apiBase}/pdf`);
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.download = `${data?.quote?.invoice_number ?? 'presupuesto'}.pdf`;
      a.click();
    } catch { alert('No se pudo generar el PDF.'); }
    finally { setPdfLoading(false); }
  };

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="w-8 h-8 border-2 border-gray-200 border-t-purple-500 rounded-full animate-spin" />
    </div>
  );

  if (fetchErr || !data) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <p className="text-gray-500 text-sm">{fetchErr ?? 'Presupuesto no encontrado'}</p>
    </div>
  );

  const { quote, company, report } = data;
  const primary   = company?.primary_color ?? '#7c3aed';
  const isAccepted = acceptance || quote.status === 'accepted';
  const canAccept  = ['sent', 'viewed'].includes(quote.status) && !isAccepted;
  const acceptData = acceptance ?? (isAccepted ? {
    accepted_by: quote.accepted_by,
    accepted_at: quote.accepted_at,
    accepted_ip: quote.accepted_ip,
    invoice_number: quote.invoice_number,
  } : null);

  return (
    <PortalLayout company={company} clientId={clientId}>
      <div className="max-w-6xl mx-auto px-4 py-8 flex flex-col lg:flex-row gap-6 items-start">

        {/* ── Documento ── */}
        <div className="flex-1 min-w-0 space-y-6">
          {/* Barra de acciones */}
          <div className="flex items-center gap-2 print:hidden">
            <Link to={`/portal/c/${clientId}`} className="text-sm text-gray-500 hover:text-gray-700">
              ← Mis documentos
            </Link>
            <div className="ml-auto flex gap-2">
              <button onClick={downloadPdf} disabled={pdfLoading}
                className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg border border-gray-200 hover:bg-gray-50">
                {pdfLoading ? '…' : (
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/>
                  </svg>
                )} Descargar PDF
              </button>
              <button onClick={() => window.print()}
                className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg border border-gray-200 hover:bg-gray-50">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"/>
                </svg>
                Imprimir
              </button>
            </div>
          </div>

          {/* Informe ejecutivo vinculado */}
          {report && (
            <div className="bg-white rounded-2xl border border-gray-100 p-6">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-bold text-gray-800 flex items-center gap-2">
                  <span className="text-lg">📋</span> Informe de proyecto
                </h2>
                <button
                  onClick={async () => {
                    try {
                      const res = await apiFetch(`${apiBase}/report-pdf`);
                      if (res.url) window.open(res.url, '_blank');
                    } catch { alert('No se pudo generar el PDF del informe.'); }
                  }}
                  className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50"
                  style={{ color: primary }}>
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/>
                  </svg>
                  Descargar informe
                </button>
              </div>
              {/* Mostrar informe completo si hay full_analysis */}
              {(report as any).full_analysis ? (
                <div className="space-y-4">
                  {(report as any).full_analysis.project_summary && (
                    <div className="bg-gray-50 rounded-xl p-4 text-sm text-gray-700 leading-relaxed border-l-4 whitespace-pre-line" style={{ borderColor: primary }}>
                      {(report as any).full_analysis.project_summary}
                    </div>
                  )}
                  {((report as any).full_analysis.solution_includes ?? []).length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">La solución incluye</p>
                      <ul className="space-y-1">
                        {(report as any).full_analysis.solution_includes.map((s: string, i: number) => (
                          <li key={i} className="flex items-start gap-2 text-sm text-gray-700">
                            <span className="font-bold flex-shrink-0" style={{ color: primary }}>•</span>{s}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {((report as any).full_analysis.work_phases ?? []).length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Fases del proyecto</p>
                      <div className="space-y-2">
                        {(report as any).full_analysis.work_phases.map((p: any) => (
                          <div key={p.number} className="flex items-start gap-3 text-sm">
                            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full text-white text-xs font-bold flex-shrink-0" style={{ background: primary }}>{p.number}</span>
                            <div><span className="font-semibold text-gray-800">{p.name}</span><span className="text-gray-400 ml-2">{formatCurrency(p.investment ?? 0, quote.currency)}</span></div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="pt-2 border-t border-gray-100 flex gap-6 text-sm flex-wrap">
                    {(report as any).full_analysis.estimated_hours && <span><span className="text-gray-400">Horas:</span> <strong>{(report as any).full_analysis.estimated_hours}h</strong></span>}
                    {(report as any).full_analysis.investment_total && <span><span className="text-gray-400">Inversión:</span> <strong style={{ color: primary }}>{formatCurrency((report as any).full_analysis.investment_total, quote.currency)}</strong></span>}
                  </div>
                </div>
              ) : (
                /* Fallback con campos básicos */
                <>
                  {report.ai_summary && <div className="bg-gray-50 rounded-xl p-4 mb-3 text-sm text-gray-700 leading-relaxed border-l-4" style={{ borderColor: primary }}>{report.ai_summary}</div>}
                  {(report.ai_deliverables ?? []).length > 0 && (
                    <ul className="space-y-1 mb-3">
                      {report.ai_deliverables.map((d: string, i: number) => <li key={i} className="flex items-start gap-2 text-sm text-gray-700"><span className="text-emerald-500">✓</span>{d}</li>)}
                    </ul>
                  )}
                  {report.estimated_hours && <div className="flex gap-6 text-sm"><span><span className="text-gray-400">Horas:</span> <strong>{report.estimated_hours}h</strong></span>{report.estimated_cost && <span><span className="text-gray-400">Coste:</span> <strong style={{ color: primary }}>{formatCurrency(report.estimated_cost, quote.currency)}</strong></span>}</div>}
                </>
              )}
            </div>
          )}

          {/* Presupuesto */}
          <InvoiceDocument invoice={quote} company={company} />
        </div>

        {/* ── Panel derecho ── */}
        <div className="w-full lg:w-72 space-y-4 lg:sticky lg:top-20 print:hidden">

          {/* Estado */}
          <div className="bg-white rounded-2xl border border-gray-100 p-5">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Estado</p>
            {isAccepted ? (
              <span className="inline-flex px-3 py-1 rounded-full text-sm font-semibold bg-emerald-100 text-emerald-700">
                ✓ Aceptado
              </span>
            ) : (
              <span className="inline-flex px-3 py-1 rounded-full text-sm font-semibold bg-amber-100 text-amber-700">
                Pendiente de aceptación
              </span>
            )}
            {quote.due_date && (
              <p className="text-xs text-gray-400 mt-2">Válido hasta: {formatDate(quote.due_date)}</p>
            )}
          </div>

          {/* Certificado o botón */}
          {isAccepted && acceptData ? (
            <AcceptanceCertificate data={acceptData} primary={primary} />
          ) : canAccept ? (
            <div className="bg-white rounded-2xl border border-gray-100 p-5">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Importe total</p>
              <p className="text-2xl font-bold mb-4" style={{ color: primary }}>
                {formatCurrency(quote.total, quote.currency)}
              </p>
              <button
                onClick={() => setShowModal(true)}
                className="w-full py-3 rounded-xl font-semibold text-white text-sm transition-opacity hover:opacity-90"
                style={{ background: primary }}
              >
                Aceptar propuesta
              </button>
              <p className="text-xs text-gray-400 text-center mt-3">
                Se registrará como firma digital con tu IP y timestamp
              </p>
            </div>
          ) : null}

          {/* Contacto */}
          <div className="bg-white rounded-2xl border border-gray-100 p-5 text-sm">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">¿Tienes dudas?</p>
            <p className="font-semibold text-gray-700">{company?.name}</p>
            {company?.email && <p className="text-gray-500 text-xs mt-0.5">{company.email}</p>}
            {company?.phone && <p className="text-gray-500 text-xs">{company.phone}</p>}
          </div>
        </div>
      </div>

      {showModal && (
        <AcceptModal
          quote={quote}
          company={company}
          onAccept={handleAccept}
          onClose={() => setShowModal(false)}
        />
      )}
    </PortalLayout>
  );
}
