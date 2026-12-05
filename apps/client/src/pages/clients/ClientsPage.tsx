import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import type { Client } from '@/types';
import { Plus, Search, Edit2, Trash2, X, ChevronRight } from 'lucide-react';

// Modal de lista: solo campos básicos (los campos CRM se editan desde la ficha)
const schema = z.object({
  name:           z.string().min(1),
  email:          z.string().email(),
  phone_whatsapp: z.string().optional(),
  company:        z.string().optional(),
  nif_cif:        z.string().optional(),
  id_type:        z.string().optional(),
  address:        z.string().optional(),
  city:           z.string().optional(),
  postal_code:    z.string().optional(),
  country:        z.string().optional(),
});
type FormData = z.infer<typeof schema>;

function ClientModal({ client, onClose }: { client?: Client; onClose: () => void }) {
  const qc = useQueryClient();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: client ?? { country: 'ES' },
  });

  const save = useMutation({
    mutationFn: (data: FormData) => client
      ? api.put(`/clients/${client.id}`, data)
      : api.post('/clients', data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['clients'] }); onClose(); },
  });

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="card p-6 w-full max-w-lg">
        <div className="flex justify-between items-center mb-5">
          <h2 className="font-bold text-gray-900">{client ? 'Editar cliente' : 'Nuevo cliente'}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={20}/></button>
        </div>
        <form onSubmit={handleSubmit(d => save.mutate(d))} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className="label">Nombre *</label>
              <input {...register('name')} className="input" placeholder="Nombre completo o empresa"/>
              {errors.name && <p className="text-red-500 text-xs mt-1">{errors.name.message}</p>}
            </div>
            <div>
              <label className="label">Email *</label>
              <input {...register('email')} type="email" className="input"/>
              {errors.email && <p className="text-red-500 text-xs mt-1">{errors.email.message}</p>}
            </div>
            <div>
              <label className="label">WhatsApp</label>
              <input {...register('phone_whatsapp')} className="input" placeholder="+34600000000"/>
            </div>
            <div>
              <label className="label">Empresa</label>
              <input {...register('company')} className="input"/>
            </div>
            <div>
              <label className="label">CIF/NIF</label>
              <input {...register('nif_cif')} className="input"/>
            </div>
            <div>
              <label className="label">Tipo de identificación</label>
              <select {...register('id_type')} className="input" title="Solo para clientes sin NIF español">
                <option value="">NIF español</option>
                <option value="02">NIF-IVA de otro país de la UE</option>
                <option value="03">Pasaporte</option>
                <option value="04">Documento oficial de su país</option>
                <option value="05">Certificado de residencia</option>
                <option value="06">Otro documento</option>
                <option value="07">No censado</option>
              </select>
            </div>
            <div className="col-span-2">
              <label className="label">Dirección</label>
              <input {...register('address')} className="input"/>
            </div>
            <div>
              <label className="label">Ciudad</label>
              <input {...register('city')} className="input"/>
            </div>
            <div>
              <label className="label">País</label>
              <input {...register('country')} className="input" placeholder="ES"/>
            </div>
          </div>
          <p className="text-xs text-gray-400">Los datos de contactos, web y notas se editan desde la ficha del cliente.</p>
          {save.isError && <p className="text-red-500 text-sm">Error al guardar. Inténtalo de nuevo.</p>}
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="btn-ghost">Cancelar</button>
            <button type="submit" disabled={isSubmitting || save.isPending} className="btn-primary">
              {save.isPending ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function ClientsPage() {
  const [search, setSearch] = useState('');
  const [segment, setSegment] = useState<'' | 'project' | 'training' | 'none' | 'no_contact'>('');
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<{ open: boolean; client?: Client }>({ open: false });
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['clients', page, search, segment],
    queryFn: () => api.get('/clients', { params: { page, limit: 20, search, ...(segment ? { segment } : {}) } }).then(r => r.data),
  });

  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/clients/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clients'] }),
  });

  const clients: Client[] = data?.data ?? [];
  const total: number = data?.total ?? 0;

  return (
    <div className="p-6">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Clientes</h1>
          <p className="text-sm text-gray-500 mt-0.5">{total} cliente{total !== 1 ? 's' : ''}</p>
        </div>
        <button onClick={() => setModal({ open: true })} className="btn-primary">
          <Plus size={16}/> Nuevo cliente
        </button>
      </div>

      <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="Tipo de cliente">
        {([['', 'Todos', null], ['project', 'De proyecto', data?.counts?.project], ['training', 'Alumnos de formación', data?.counts?.training], ['none', 'Sin proyecto ni formación', null], ['no_contact', 'No contacto', data?.counts?.no_contact]] as const).map(([k, label, n]) => (
          <button key={k || 'all'} type="button" aria-pressed={segment === k} onClick={() => { setSegment(k); setPage(1); }}
            className={`text-sm px-3 py-1.5 rounded-full border ${segment === k ? 'font-semibold text-white border-transparent' : k === 'no_contact' && n ? 'border-red-300 text-red-700 font-semibold hover:bg-red-50' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
            style={segment === k ? { background: k === 'no_contact' ? '#dc2626' : 'var(--primary)' } : undefined}>
            {label}{typeof n === 'number' ? ` (${n})` : ''}
          </button>
        ))}
      </div>
      <div className="relative mb-4 max-w-sm">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
        <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
          className="input pl-9" placeholder="Buscar por nombre, email..."/>
      </div>

      <div className="card overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-100">
              <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Cliente</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Empresa</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Tipo</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Teléfono</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Alta</th>
              <th className="px-4 py-3"/>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {isLoading ? (
              [...Array(5)].map((_, i) => (
                <tr key={i}><td colSpan={6} className="px-4 py-3">
                  <div className="h-4 bg-gray-100 rounded animate-pulse w-3/4"/>
                </td></tr>
              ))
            ) : clients.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-12 text-center text-gray-400 text-sm">
                {search ? 'Sin resultados para esa búsqueda' : 'Aún no hay clientes. ¡Crea el primero!'}
              </td></tr>
            ) : clients.map(c => (
              <tr key={c.id}
                onClick={() => navigate(`/clients/${c.id}`)}
                className="hover:bg-gray-50 transition-colors cursor-pointer group">
                <td className="px-4 py-3">
                  <div className="font-medium text-sm text-gray-900 group-hover:text-[var(--primary)] transition-colors">
                    {c.name}
                    {(c as any).no_contact && (
                      <span className="ml-2 align-middle text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-600 text-white" title={`No responde desde hace ${(c as any).no_contact.days} días (${(c as any).no_contact.attempts} intentos)`}>
                        NO CONTACTO · {(c as any).no_contact.days} d
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-gray-400">{c.email}</div>
                </td>
                <td className="px-4 py-3 text-sm text-gray-600">{(c as any).company ?? '—'}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {((c as any).client_projects ?? []).length > 0 && (
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-blue-100 text-blue-700" title={(c as any).client_projects.join('\n')}>
                        Proyecto{(c as any).client_projects.length > 1 ? ` · ${(c as any).client_projects.length}` : ''}
                      </span>
                    )}
                    {((c as any).client_trainings ?? []).map((t: string) => (
                      <span key={t} className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 max-w-[180px] truncate" title={`Alumno de: ${t}`}>{t}</span>
                    ))}
                    {!((c as any).client_projects ?? []).length && !((c as any).client_trainings ?? []).length && <span className="text-xs text-gray-300">—</span>}
                  </div>
                </td>
                <td className="px-4 py-3 text-sm text-gray-600">{c.phone_whatsapp ?? '—'}</td>
                <td className="px-4 py-3 text-xs text-gray-400">{formatDate(c.created_at)}</td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-1 justify-end" onClick={e => e.stopPropagation()}>
                    <button onClick={() => setModal({ open: true, client: c })}
                      className="p-1.5 text-gray-400 hover:text-blue-500 hover:bg-blue-50 rounded-lg transition-colors">
                      <Edit2 size={15}/>
                    </button>
                    <button onClick={() => confirm('¿Eliminar este cliente?') && del.mutate(c.id)}
                      className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors">
                      <Trash2 size={15}/>
                    </button>
                    <ChevronRight size={14} className="text-gray-300 group-hover:text-[var(--primary)] transition-colors ml-1"/>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {total > 20 && (
          <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between">
            <p className="text-xs text-gray-500">Mostrando {(page-1)*20+1}–{Math.min(page*20, total)} de {total}</p>
            <div className="flex gap-2">
              <button disabled={page === 1} onClick={() => setPage(p => p-1)} className="btn-ghost text-xs py-1 px-3 disabled:opacity-40">Anterior</button>
              <button disabled={page*20 >= total} onClick={() => setPage(p => p+1)} className="btn-ghost text-xs py-1 px-3 disabled:opacity-40">Siguiente</button>
            </div>
          </div>
        )}
      </div>

      {modal.open && <ClientModal client={modal.client} onClose={() => setModal({ open: false })}/>}
    </div>
  );
}
