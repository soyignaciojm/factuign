import { useState, useEffect } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import { formatCurrency, formatDate } from '@/lib/utils';
import { LifeBuoy } from 'lucide-react';
import { PortalLayout } from './PortalLayout';
import { PortalProjects, PortalTickets, type PortalProject, type PortalTicket } from './PortalExtras';

async function apiFetch(path: string) {
  const res = await fetch(`/v1${path}`);
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

const STATUS_STYLE: Record<string, string> = {
  paid:           'bg-emerald-100 text-emerald-700',
  sent:           'bg-blue-100 text-blue-700',
  viewed:         'bg-blue-100 text-blue-700',
  overdue:        'bg-red-100 text-red-700',
  partially_paid: 'bg-amber-100 text-amber-700',
  refunded:       'bg-gray-100 text-gray-500',
  accepted:       'bg-emerald-100 text-emerald-700',
};
const STATUS_LABEL: Record<string, string> = {
  paid: 'Pagada', sent: 'Enviada', viewed: 'Vista', overdue: 'Vencida',
  partially_paid: 'Parcial', refunded: 'Rectificada', accepted: '✓ Aceptado',
};

export default function PortalClientPage() {
  const { clientId } = useParams<{ clientId: string }>();

  const [data, setData]       = useState<{ client: any; invoices: any[]; company: any } | null>(null);
  const [quotes, setQuotes]   = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState<string | null>(null);
  const [filter, setFilter]   = useState<'all' | 'pending' | 'paid'>('all');
  const [params] = useSearchParams();
  const [section, setSection] = useState<'project' | 'invoices' | 'quotes' | 'tickets'>(params.get('s') === 'tickets' ? 'tickets' : 'invoices');
  const [projects, setProjects] = useState<PortalProject[]>([]);
  const [tickets, setTickets]   = useState<PortalTicket[]>([]);
  const [ticketsReady, setTicketsReady] = useState(false);

  useEffect(() => {
    if (!clientId) return;
    Promise.all([
      apiFetch(`/portal/c/${clientId}`),
      apiFetch(`/portal/c/${clientId}/quotes`).catch(() => ({ quotes: [] })),
      apiFetch(`/portal/c/${clientId}/projects`).catch(() => ({ projects: [] })),
      apiFetch(`/portal/c/${clientId}/tickets`).catch(() => ({ ready: false, tickets: [] })),
    ]).then(([inv, qt, pr, tk]) => {
      const un = (x: any) => x?.data ?? x;
      setData(inv);
      setQuotes(qt.quotes ?? []);
      const list: PortalProject[] = un(pr)?.projects ?? [];
      setProjects(list);
      setTickets(un(tk)?.tickets ?? []);
      setTicketsReady(un(tk)?.ready === true);
      // Quien tiene un proyecto en marcha entra viendo su estado.
      if (list.length && params.get('s') !== 'tickets') setSection('project');
    }).catch(() => setError('No se pudo cargar el portal. Comprueba el enlace.'))
      .finally(() => setLoading(false));
  }, [clientId]);

  useEffect(() => {
    if (data?.company?.primary_color) {
      document.documentElement.style.setProperty('--portal-primary', data.company.primary_color);
    }
  }, [data]);

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="w-8 h-8 border-2 border-gray-200 border-t-purple-500 rounded-full animate-spin" />
    </div>
  );

  if (error || !data) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <p className="text-gray-500 text-sm">{error ?? 'Portal no disponible'}</p>
    </div>
  );

  const { client, invoices, company } = data;
  const primary = company?.primary_color ?? '#7c3aed';

  // Mapa: id de factura original → número de la rectificativa que la referencia
  const creditNoteMap: Record<string, string> = {};
  invoices.forEach(inv => {
    if (inv.converted_from_id && inv.total < 0) {
      creditNoteMap[inv.converted_from_id] = inv.invoice_number;
    }
  });

  const isCreditNote = (inv: any) => inv.total < 0 || inv.invoice_number?.startsWith('R-');
  const canPay = (inv: any) =>
    !isCreditNote(inv) &&
    inv.status !== 'paid' &&
    inv.status !== 'refunded' &&
    inv.total > 0;

  const filtered = invoices.filter(inv => {
    if (filter === 'paid')    return inv.status === 'paid';
    if (filter === 'pending') return inv.status !== 'paid' && inv.status !== 'refunded' && !isCreditNote(inv);
    return true;
  });

  // Para los KPIs, excluir rectificativas y facturas rectificadas
  const totalPending = invoices
    .filter(i => !['paid','refunded'].includes(i.status) && !isCreditNote(i) && i.total > 0)
    .reduce((a, i) => a + i.total, 0);
  const totalPaid = invoices
    .filter(i => i.status === 'paid')
    .reduce((a, i) => a + i.total, 0);
  const currency = invoices[0]?.currency ?? 'EUR';

  return (
    <PortalLayout company={company} clientId={clientId}>
      <div className="max-w-4xl mx-auto px-4 py-8">

        {/* Bienvenida */}
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-gray-900">Hola, {client.name}</h1>
          <p className="text-gray-500 text-sm mt-1">{projects.length ? 'Aquí puedes seguir tu proyecto, ver tus facturas y escribirnos.' : 'Aquí puedes ver y descargar todas tus facturas.'}</p>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-2 gap-4 mb-8">
          <div className="bg-white rounded-2xl border border-gray-100 p-5">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Pendiente de pago</p>
            <p className="text-2xl font-bold mt-1" style={{ color: primary }}>
              {formatCurrency(totalPending, currency)}
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 p-5">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Total pagado</p>
            <p className="text-2xl font-bold mt-1 text-emerald-600">
              {formatCurrency(totalPaid, currency)}
            </p>
          </div>
        </div>

        {/* Selector de sección */}
        <div className="flex flex-wrap gap-1 mb-6 bg-gray-100 rounded-xl p-1 w-fit">
          {projects.length > 0 && (
            <button onClick={() => setSection('project')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${section === 'project' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}>
              {projects.length > 1 ? 'Proyectos' : 'Proyecto'}
            </button>
          )}
          <button onClick={() => setSection('invoices')}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${section === 'invoices' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}>
            Facturas
          </button>
          <button onClick={() => setSection('quotes')}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${section === 'quotes' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}>
            Presupuestos {quotes.length > 0 && <span className="ml-1 bg-blue-100 text-blue-700 text-xs px-1.5 py-0.5 rounded-full">{quotes.length}</span>}
          </button>
          {ticketsReady && (
            <button onClick={() => setSection('tickets')} aria-pressed={section === 'tickets'}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold text-white transition-opacity hover:opacity-90 ${section === 'tickets' ? 'shadow ring-2 ring-white' : ''}`}
              style={{ background: primary }}>
              <LifeBuoy size={15} aria-hidden="true"/> Soporte {tickets.some(t => t.status === 'answered') && <span className="ml-0.5 bg-white/25 text-white text-xs px-1.5 py-0.5 rounded-full">{tickets.filter(t => t.status === 'answered').length}</span>}
            </button>
          )}
        </div>

        {section === 'project' && <PortalProjects projects={projects}/>}
        {section === 'tickets' && ticketsReady && (
          <PortalTickets clientId={clientId!} tickets={tickets} projects={projects} primary={primary}
            onChange={t => setTickets(list => [t, ...list.filter(x => x.id !== t.id)])}/>
        )}

        {/* ── PRESUPUESTOS ── */}
        {section === 'quotes' && (
          <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
            {quotes.length === 0 ? (
              <div className="py-16 text-center text-gray-400 text-sm">No tienes presupuestos pendientes</div>
            ) : (
              <div className="divide-y divide-gray-50">
                {quotes.map(q => (
                  <div key={q.id} className="px-5 py-4 flex items-start gap-4 hover:bg-gray-50 transition-colors">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-sm font-bold text-gray-900">{q.invoice_number}</span>
                        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${STATUS_STYLE[q.status] ?? 'bg-gray-100 text-gray-600'}`}>
                          {STATUS_LABEL[q.status] ?? q.status}
                        </span>
                      </div>
                      <p className="text-xs text-gray-400 mt-0.5">
                        {formatDate(q.created_at)}
                        {q.due_date && ` · Válido hasta ${formatDate(q.due_date)}`}
                      </p>
                      {q.status === 'accepted' && q.accepted_at && (
                        <p className="text-xs text-emerald-600 mt-1 font-medium">
                          Aceptado el {new Date(q.accepted_at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })} por {q.accepted_by}
                        </p>
                      )}
                    </div>
                    <span className="font-mono font-bold text-gray-800 shrink-0">{formatCurrency(q.total, q.currency)}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <Link to={`/portal/c/${clientId}/quote/${q.id}`}
                        className="flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors">
                        Ver
                      </Link>
                      {['sent', 'viewed'].includes(q.status) && (
                        <Link to={`/portal/c/${clientId}/quote/${q.id}`}
                          className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg text-white transition-opacity hover:opacity-90"
                          style={{ background: primary }}>
                          Aceptar
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── FACTURAS ── */}
        {section === 'invoices' && <>
        {/* Filtros */}
        <div className="flex gap-2 mb-4">
          {(['all', 'pending', 'paid'] as const).map(f => (
            <button key={f} onClick={() => setFilter(f)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                filter === f ? 'text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
              style={filter === f ? { background: primary } : {}}>
              {f === 'all' ? 'Todas' : f === 'pending' ? 'Pendientes' : 'Pagadas'}
            </button>
          ))}
          <span className="ml-auto text-xs text-gray-400 self-center">
            {filtered.length} factura{filtered.length !== 1 ? 's' : ''}
          </span>
        </div>

        {/* Lista */}
        <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
          {filtered.length === 0 ? (
            <div className="py-16 text-center text-gray-400 text-sm">No hay facturas en este filtro</div>
          ) : (
            <div className="divide-y divide-gray-50">
              {filtered.map(inv => {
                const creditRef  = creditNoteMap[inv.id];    // rectificativa que la cancela
                const isCredit   = isCreditNote(inv);
                const isRefunded = inv.status === 'refunded';

                return (
                  <div key={inv.id} className={`px-5 py-4 flex items-start gap-4 hover:bg-gray-50 transition-colors ${isRefunded || isCredit ? 'opacity-75' : ''}`}>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-sm font-bold text-gray-900">{inv.invoice_number}</span>
                        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${STATUS_STYLE[inv.status] ?? 'bg-gray-100 text-gray-600'}`}>
                          {isCredit ? 'Rectificativa' : (STATUS_LABEL[inv.status] ?? inv.status)}
                        </span>
                      </div>
                      <p className="text-xs text-gray-400 mt-0.5">
                        {formatDate(inv.created_at)}
                        {inv.due_date && ` · Vence ${formatDate(inv.due_date)}`}
                      </p>
                      {/* Aviso si esta factura ha sido rectificada */}
                      {creditRef && (
                        <p className="text-xs text-amber-600 mt-1 font-medium">
                          ⚠ Esta factura ha sido rectificada mediante {creditRef}
                        </p>
                      )}
                      {/* Aviso si es una rectificativa */}
                      {isCredit && (
                        <p className="text-xs text-gray-500 mt-1">
                          Documento rectificativo · No requiere pago
                        </p>
                      )}
                    </div>

                    <span className={`font-mono font-bold shrink-0 ${isCredit || isRefunded ? 'text-gray-400' : 'text-gray-800'}`}>
                      {formatCurrency(inv.total, inv.currency)}
                    </span>

                    <div className="flex items-center gap-1 shrink-0">
                      <Link to={`/portal/c/${clientId}/invoice/${inv.id}`}
                        className="flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors">
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/>
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/>
                        </svg>
                        Ver
                      </Link>
                      {canPay(inv) && (
                        <Link to={`/portal/c/${clientId}/invoice/${inv.id}`}
                          className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg text-white transition-opacity hover:opacity-90"
                          style={{ background: primary }}>
                          Pagar
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        </>}

      </div>
    </PortalLayout>
  );
}
