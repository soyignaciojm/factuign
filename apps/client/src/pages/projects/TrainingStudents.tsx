import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatCurrency, statusBadgeClass, STATUS_LABELS } from '@/lib/utils';
import { Users, Plus, Trash2, Loader2, FileText } from 'lucide-react';

interface Student {
  client: { id: string; name: string; company?: string | null; email?: string | null };
  added_at: string | null;
  access_at?: string | null;
  access_error?: string | null;
  invoices: { id: string; invoice_number: string; status: string; total: number; currency: string }[];
}

const errorText = (e: any) => { const m = e?.response?.data?.message; return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido guardar. Inténtalo de nuevo.'); };

/** Alumnos de una formación: cada uno es un cliente y lleva dentro su factura. */
export default function TrainingStudents({ projectId, projectName, price, currency, capacity }: {
  projectId: string; projectName: string; price: number; currency: string; capacity: number;
}) {
  const qc = useQueryClient();
  const [clientId, setClientId] = useState('');
  const [withInvoice, setWithInvoice] = useState(true);

  const { data: students = [], isLoading } = useQuery<Student[]>({
    queryKey: ['project-students', projectId],
    queryFn: () => api.get(`/projects/${projectId}/students`).then(r => r.data ?? []),
  });
  const { data: clients = [] } = useQuery<{ id: string; name: string }[]>({
    queryKey: ['clients-all'],
    queryFn: () => api.get('/clients?limit=100').then(r => r.data?.data ?? []),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['project-students', projectId] });
    qc.invalidateQueries({ queryKey: ['project', projectId] });
    qc.invalidateQueries({ queryKey: ['project-docs', projectId] });
    qc.invalidateQueries({ queryKey: ['projects'] });
  };

  // La factura se emite y se envía en el momento (no se queda en borrador): pasarla a «enviada»
  // es lo que manda al alumno el correo con el enlace de pago.
  const createInvoice = async (cid: string) => {
    const { data: inv } = await api.post('/invoices', {
      client_id: cid, project_id: projectId, type: 'invoice', currency, tax_rate: 0,
      items: [{ description: `Formación: ${projectName}`, quantity: 1, unit_price: price }],
    });
    await api.put(`/invoices/${inv.id}/status`, { status: 'sent' });
  };

  const add = useMutation({
    mutationFn: async () => {
      await api.post(`/projects/${projectId}/students`, { client_id: clientId });
      if (withInvoice && price > 0) await createInvoice(clientId);
    },
    onSuccess: () => setClientId(''),
    onSettled: refresh,
  });
  const invoice = useMutation({ mutationFn: (cid: string) => createInvoice(cid), onSettled: refresh });
  const remove = useMutation({ mutationFn: (cid: string) => api.delete(`/projects/${projectId}/students/${cid}`), onSettled: refresh });

  const taken = new Set(students.map(s => s.client.id));
  const available = clients.filter(c => !taken.has(c.id));
  const full = capacity > 0 && students.length >= capacity;

  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 mb-4">
        <Users size={15} className="text-gray-400"/>
        <h2 className="font-semibold text-gray-900 text-sm">Alumnos</h2>
        <span className="text-xs text-gray-400">{students.length}{capacity > 0 ? ` de ${capacity} plazas` : ''}</span>
      </div>

      {isLoading ? <Loader2 className="animate-spin text-gray-300" size={18}/> : students.length === 0 ? (
        <p className="text-sm text-gray-400 mb-4">Todavía no hay alumnos. Añade abajo a cada cliente que se apunte.</p>
      ) : (
        <ul className="divide-y divide-gray-50 mb-4">
          {students.map(s => (
            <li key={s.client.id} className="py-2.5 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <Link to={`/clients/${s.client.id}`} className="text-sm font-semibold text-gray-900 hover:underline truncate block">{s.client.name}</Link>
                {(s.client.company || s.client.email) && <p className="text-xs text-gray-400 truncate">{[s.client.company, s.client.email].filter(Boolean).join(' · ')}</p>}
                {s.access_at && <p className="text-xs text-emerald-700">Acceso al curso enviado</p>}
                {!s.access_at && s.access_error && <p className="text-xs text-red-500" title={s.access_error}>No se pudo dar acceso al curso; se reintenta solo</p>}
              </div>
              <div className="text-right shrink-0">
                {s.invoices.length ? s.invoices.map(i => (
                  <Link key={i.id} to="/invoices" className="flex items-center gap-2 justify-end text-xs hover:underline">
                    <FileText size={12} className="text-gray-400"/>
                    <span className="font-mono font-semibold text-gray-700">{i.invoice_number}</span>
                    <span className="font-mono">{formatCurrency(i.total, i.currency)}</span>
                    <span className={statusBadgeClass(i.status)}>{STATUS_LABELS[i.status] ?? i.status}</span>
                  </Link>
                )) : price > 0 ? (
                  <button type="button" disabled={invoice.isPending} onClick={() => invoice.mutate(s.client.id)} className="btn-ghost text-xs py-1 px-2">
                    <Plus size={12}/> Emitir y enviar factura
                  </button>
                ) : <span className="text-xs text-gray-400">Gratuita, sin factura</span>}
              </div>
              <button type="button" disabled={remove.isPending} aria-label={`Quitar a ${s.client.name} de la formación`}
                onClick={() => window.confirm(`¿Quitar a ${s.client.name} de esta formación?${s.invoices.length ? ' Su factura no se borra: mientras exista seguirá apareciendo como alumno. Anúlala en Facturas si corresponde.' : ''}`) && remove.mutate(s.client.id)}
                className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded shrink-0">
                <Trash2 size={14}/>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="border border-dashed border-gray-200 rounded-xl p-3 space-y-2">
        <div className="flex gap-2">
          <div className="flex-1 min-w-0">
            <select value={clientId} onChange={e => setClientId(e.target.value)} className="input" aria-label="Cliente que se apunta">
              <option value="">Elige el cliente que se apunta…</option>
              {available.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <button type="button" onClick={() => add.mutate()} disabled={!clientId || add.isPending} className="btn-primary text-sm disabled:opacity-40 shrink-0">
            {add.isPending ? <Loader2 size={14} className="animate-spin"/> : <Plus size={14}/>} Añadir alumno
          </button>
        </div>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          {price > 0 ? (
            <label className="flex items-center gap-2 text-xs text-gray-600 cursor-pointer">
              <input type="checkbox" checked={withInvoice} onChange={e => setWithInvoice(e.target.checked)}/>
              Emitir su factura de {formatCurrency(price, currency)} y enviársela por correo con el enlace de pago
            </label>
          ) : <span className="text-xs text-gray-400">Formación gratuita: no se crea factura.</span>}
          <Link to="/clients" className="text-xs text-gray-500 hover:underline">¿No está en la lista? Créalo en Clientes</Link>
        </div>
        {full && <p className="text-xs text-amber-700">Ya has cubierto todas las plazas.</p>}
        {(add.isError || invoice.isError || remove.isError) && <p className="text-xs text-red-500">{errorText(add.error ?? invoice.error ?? remove.error)}</p>}
      </div>
    </div>
  );
}
