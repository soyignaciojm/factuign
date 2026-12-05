import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatCurrency, formatDate, statusBadgeClass, STATUS_LABELS } from '@/lib/utils';
import type { Invoice } from '@/types';
import { Plus, Download, Trash2, Search, FileCheck, ShieldCheck, ExternalLink, FileMinus } from 'lucide-react';
import { InvoiceModal } from './InvoiceModal';
import { VerifactuBadge } from '../settings/VerifactuSection';

const STATUS_OPTIONS = ['draft','sent','viewed','paid','overdue','cancelled'];

export default function InvoicesPage() {
  const [search, setSearch]   = useState('');
  const [statusF, setStatusF] = useState('');
  const [page, setPage]       = useState(1);
  const [modal, setModal]     = useState<{ open: boolean; invoice?: Invoice }>({ open: false });
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['invoices', page, search, statusF],
    queryFn: () => api.get('/invoices', {
      params: { page, limit: 20, search, status: statusF || undefined, type: 'invoice' },
    }).then(r => r.data),
  });

  // Con Veri*factu activo la lista enseña cómo va el registro de cada factura ante la Agencia Tributaria.
  const { data: company } = useQuery<{ verifactu?: { enabled?: boolean } }>({ queryKey: ['company'], queryFn: () => api.get('/company').then(r => r.data), staleTime: 300_000 });
  const vf = company?.verifactu?.enabled === true;
  const headers = ['Número', 'Cliente', 'Total', 'Estado', ...(vf ? ['Hacienda'] : []), 'Fecha', ''];

  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/invoices/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['invoices'] }),
    onError: (e: any) => alert(e.response?.data?.message ?? 'No se ha podido eliminar'),
  });

  const creditNote = useMutation({
    mutationFn: (id: string) => api.post(`/invoices/${id}/credit-note`).then(r => r.data),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] });
      setModal({ open: true, invoice: data });
    },
    onError: (e: any) => alert(e.response?.data?.message ?? 'Error al crear el abono'),
  });

  const verify = useMutation({
    mutationFn: (id: string) => api.post(`/payments/verify/${id}`).then(r => r.data),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['invoices'] });
      if (result.synced) {
        alert(`✓ Pago verificado. La factura ha sido marcada como pagada.`);
      } else {
        alert(`Estado en Stripe: ${result.pi_status}. La factura no ha cambiado de estado.`);
      }
    },
    onError: (e: any) => alert(`Error al verificar: ${e.response?.data?.message ?? e.message}`),
  });

  const invoices: Invoice[] = data?.data ?? [];
  const total: number       = data?.total ?? 0;

  return (
    <div className="p-6">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Facturas</h1>
          <p className="text-sm text-gray-500 mt-0.5">{total} factura{total !== 1 ? 's' : ''}</p>
        </div>
        <button className="btn-primary" onClick={() => setModal({ open: true })}>
          <Plus size={16}/> Nueva factura
        </button>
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
              {headers.map(h => (
                <th key={h} className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {isLoading ? [...Array(5)].map((_,i) => (
              <tr key={i}><td colSpan={headers.length} className="px-4 py-3"><div className="h-4 bg-gray-100 rounded animate-pulse"/></td></tr>
            )) : invoices.length === 0 ? (
              <tr><td colSpan={headers.length} className="px-4 py-12 text-center text-gray-400 text-sm">Sin facturas</td></tr>
            ) : invoices.map(inv => (
              <tr key={inv.id} className="hover:bg-gray-50 transition-colors cursor-pointer"
                onClick={() => setModal({ open: true, invoice: inv })}>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-1.5">
                    {inv.invoice_number.startsWith('BORRADOR-')
                      ? <span className="text-sm text-gray-400 italic" title="Recibirá su número al emitirla">Sin número</span>
                      : <span className="font-mono text-sm font-semibold">{inv.invoice_number}</span>}
                    {inv.converted_from_id && (
                      <span title="Originada desde un presupuesto" className="text-purple-400">
                        <FileCheck size={13}/>
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-4 py-3"><div className="text-sm font-medium">{inv.client?.name}</div><div className="text-xs text-gray-400">{inv.client?.email}</div></td>
                <td className="px-4 py-3 font-mono text-sm font-bold">{formatCurrency(inv.total, inv.currency)}</td>
                <td className="px-4 py-3"><span className={statusBadgeClass(inv.status)}>{STATUS_LABELS[inv.status]}</span></td>
                {vf && <td className="px-4 py-3">{(inv as any).verifactu ? <VerifactuBadge status={(inv as any).verifactu.status} title={(inv as any).verifactu.error ?? undefined}/> : <span className="text-xs text-gray-300">—</span>}</td>}
                <td className="px-4 py-3 text-xs text-gray-400">{formatDate((inv as any).issued_at ?? inv.created_at)}</td>
                <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                  <div className="flex items-center gap-1 justify-end">
                    <button
                      onClick={() => api.get(`/invoices/${inv.id}/pdf`).then(r => fetch(r.data.url)).then(r => r.blob()).then(blob => {
                        const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
                        a.download = `${inv.invoice_number}.pdf`; a.click();
                      })}
                      className="p-1.5 text-gray-400 hover:text-blue-500 hover:bg-blue-50 rounded" title="Descargar PDF">
                      <Download size={14}/>
                    </button>
                    {inv.client_id && (
                      <a
                        href={`/portal/c/${inv.client_id}/invoice/${inv.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 text-gray-400 hover:text-purple-600 hover:bg-purple-50 rounded"
                        title="Ver portal del cliente"
                        onClick={e => e.stopPropagation()}
                      >
                        <ExternalLink size={14}/>
                      </a>
                    )}
                    {['sent', 'viewed', 'overdue'].includes(inv.status) && (inv.stripe_payment_intent_id || inv.stripe_payment_link || inv.payment_link) && inv.total >= 0 && (
                      <button
                        onClick={() => verify.mutate(inv.id)}
                        disabled={verify.isPending}
                        className="p-1.5 text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 rounded disabled:opacity-40"
                        title="Verificar pago en Stripe">
                        <ShieldCheck size={14}/>
                      </button>
                    )}
                    {['paid', 'sent', 'viewed', 'overdue', 'partially_paid'].includes(inv.status) && !String((inv as any).invoice_kind ?? '').startsWith('R') && (
                      <button
                        onClick={() => {
                          if (confirm(`¿Crear una factura rectificativa para ${inv.invoice_number}?\n\nSe generará una factura rectificativa (serie R) con importes negativos que cancela la original. La factura original quedará marcada como "Reembolsada".`)) {
                            creditNote.mutate(inv.id);
                          }
                        }}
                        disabled={creditNote.isPending}
                        className="p-1.5 text-gray-400 hover:text-orange-500 hover:bg-orange-50 rounded disabled:opacity-40"
                        title="Crear factura rectificativa">
                        <FileMinus size={14}/>
                      </button>
                    )}
                    {inv.status === 'draft' && !(inv as any).number_reserved_at && (
                      <button onClick={() => confirm('¿Eliminar factura?') && del.mutate(inv.id)}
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
          defaultType="invoice"
          onClose={() => setModal({ open: false })}
        />
      )}
    </div>
  );
}
