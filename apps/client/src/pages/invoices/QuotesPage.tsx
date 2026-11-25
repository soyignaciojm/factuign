import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatCurrency, formatDate, statusBadgeClass, STATUS_LABELS } from '@/lib/utils';
import type { Invoice } from '@/types';
import { Plus, Download, Trash2, Search, ArrowRight, Sparkles, ExternalLink, FileText } from 'lucide-react';
import { InvoiceModal } from './InvoiceModal';

const STATUS_OPTIONS = ['draft','sent','viewed','accepted','overdue','cancelled','converted'];

export default function QuotesPage() {
  const navigate = useNavigate();
  const [search, setSearch]   = useState('');
  const [statusF, setStatusF] = useState('');
  const [page, setPage]       = useState(1);
  const [modal, setModal]     = useState<{ open: boolean; invoice?: Invoice }>({ open: false });
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['quotes', page, search, statusF],
    queryFn: () => api.get('/invoices', {
      params: { page, limit: 20, search, status: statusF || undefined, type: 'quote' },
    }).then(r => r.data),
  });

  const convert = useMutation({
    mutationFn: (id: string) => api.post(`/invoices/${id}/convert`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['quotes'] });
      qc.invalidateQueries({ queryKey: ['invoices'] });
    },
  });

  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/invoices/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['quotes'] }),
  });

  const quotes: Invoice[] = data?.data ?? [];
  const total: number     = data?.total ?? 0;

  const canConvert = (q: Invoice) => !['converted','cancelled','draft'].includes(q.status);

  return (
    <div className="p-6">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Presupuestos</h1>
          <p className="text-sm text-gray-500 mt-0.5">{total} presupuesto{total !== 1 ? 's' : ''}</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-primary" onClick={() => setModal({ open: true })}>
            <Plus size={16}/> Nuevo presupuesto
          </button>
        </div>
      </div>

      <div className="flex gap-3 mb-4 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
          <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
            className="input pl-9" placeholder="Buscar por número…"/>
        </div>
        <select value={statusF} onChange={e => { setStatusF(e.target.value); setPage(1); }} className="input w-auto">
          <option value="">Todos los estados</option>
          {STATUS_OPTIONS.map(s => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
      </div>

      <div className="card overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-100">
              {['Número','Cliente','Total','Estado','Fecha',''].map(h => (
                <th key={h} className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {isLoading ? [...Array(5)].map((_,i) => (
              <tr key={i}><td colSpan={6} className="px-4 py-3"><div className="h-4 bg-gray-100 rounded animate-pulse"/></td></tr>
            )) : quotes.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-12 text-center text-gray-400 text-sm">Sin presupuestos</td></tr>
            ) : quotes.map(q => (
              <tr key={q.id} className="hover:bg-gray-50 transition-colors cursor-pointer"
                onClick={() => setModal({ open: true, invoice: q })}>
                <td className="px-4 py-3"><span className="font-mono text-sm font-semibold">{q.invoice_number}</span></td>
                <td className="px-4 py-3"><div className="text-sm font-medium">{q.client?.name}</div><div className="text-xs text-gray-400">{q.client?.email}</div></td>
                <td className="px-4 py-3 font-mono text-sm font-bold">{formatCurrency(q.total, q.currency)}</td>
                <td className="px-4 py-3">
                  <span className={q.status === 'accepted' ? 'badge-paid' : statusBadgeClass(q.status)}>
                    {q.status === 'accepted' ? '✓ Aceptado' : STATUS_LABELS[q.status]}
                  </span>
                  {q.status === 'accepted' && (q as any).accepted_at && (
                    <p className="text-xs text-emerald-600 mt-0.5">
                      {new Date((q as any).accepted_at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}
                    </p>
                  )}
                </td>
                <td className="px-4 py-3 text-xs text-gray-400">
                  <div>{formatDate(q.created_at)}</div>
                  {q.status === 'accepted' && (q as any).accepted_by && (
                    <div className="text-emerald-600 font-medium">{(q as any).accepted_by}</div>
                  )}
                </td>
                <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                  <div className="flex items-center gap-1 justify-end">
                    {q.client_id && ['sent','viewed','accepted'].includes(q.status) && (
                      <a href={`/portal/c/${q.client_id}/quote/${q.id}`} target="_blank" rel="noopener noreferrer"
                        className="p-1.5 text-gray-400 hover:text-purple-600 hover:bg-purple-50 rounded"
                        title="Ver en portal del cliente" onClick={e => e.stopPropagation()}>
                        <ExternalLink size={14}/>
                      </a>
                    )}
                    <button
                      onClick={() => api.get(`/invoices/${q.id}/pdf`).then(r => fetch(r.data.url)).then(r => r.blob()).then(blob => {
                        const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
                        a.download = `${q.invoice_number}.pdf`; a.click();
                      })}
                      className="p-1.5 text-gray-400 hover:text-blue-500 hover:bg-blue-50 rounded" title="Descargar PDF">
                      <Download size={14}/>
                    </button>
                    {canConvert(q) && (
                      <button
                        onClick={() => confirm('¿Convertir este presupuesto en factura?') && convert.mutate(q.id)}
                        className="p-1.5 text-gray-400 hover:text-green-600 hover:bg-green-50 rounded"
                        title="Convertir a factura">
                        <ArrowRight size={14}/>
                      </button>
                    )}
                    {q.status === 'draft' && (
                      <button onClick={() => confirm('¿Eliminar presupuesto?') && del.mutate(q.id)}
                        className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded">
                        <Trash2 size={14}/>
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {total > 20 && (
          <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between">
            <p className="text-xs text-gray-500">{(page-1)*20+1}–{Math.min(page*20,total)} de {total}</p>
            <div className="flex gap-2">
              <button disabled={page===1} onClick={()=>setPage(p=>p-1)} className="btn-ghost text-xs py-1 px-3 disabled:opacity-40">Anterior</button>
              <button disabled={page*20>=total} onClick={()=>setPage(p=>p+1)} className="btn-ghost text-xs py-1 px-3 disabled:opacity-40">Siguiente</button>
            </div>
          </div>
        )}
      </div>

      {modal.open && (
        <InvoiceModal
          invoice={modal.invoice}
          defaultType="quote"
          onClose={() => setModal({ open: false })}
        />
      )}
    </div>
  );
}
