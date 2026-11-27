import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api } from '@/lib/api';
import ProjectsCalendar from './ProjectsCalendar';
import TrainingsPanel from './TrainingsPanel';
import { KindSelector, TrainingFields, emptyTraining, trainingFrom, trainingEconomics, MODALITY_LABELS, type ProjectKind, type TrainingData } from './TrainingFields';
import { formatCurrency, formatDate, STATUS_LABELS } from '@/lib/utils';
import type { Project, Client } from '@/types';
import { Plus, X, Minus, Trash2, Search, Sparkles, GraduationCap } from 'lucide-react';

const sectionSchema = z.object({
  name:        z.string().min(1),
  description: z.string().optional(),
  amount:      z.coerce.number().min(0),
  due_date:    z.string().optional(),
  start_time:  z.string().optional(),
  end_time:    z.string().optional(),
  status:      z.string().optional(),
});
const schema = z.object({
  client_id:   z.string().optional(),
  name:        z.string().min(1),
  description: z.string().optional(),
  status:      z.enum(['draft','active','completed','cancelled']).default('draft'),
  currency:    z.string().default('EUR'),
  notes:       z.string().optional(),
  start_date:  z.string().optional(),
  end_date:    z.string().optional(),
  sections:    z.array(sectionSchema).default([]),
});
type FormData = z.infer<typeof schema>;

const STATUS_COLORS: Record<string,string> = {
  draft: 'bg-gray-100 text-gray-600', active: 'bg-blue-100 text-blue-700',
  completed: 'bg-emerald-100 text-emerald-700', cancelled: 'bg-red-100 text-red-700',
};

function ProjectModal({ onClose }: { onClose: () => void }) {
  const project: Project | undefined = undefined;
  const qc = useQueryClient();
  const { data: clients } = useQuery<Client[]>({
    queryKey: ['clients-all'],
    queryFn: () => api.get('/clients?limit=100').then(r => r.data?.data ?? []),
  });

  const { register, handleSubmit, control, watch, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema) as any,
    defaultValues: project ? {
      client_id: project.client_id, name: project.name,
      description: project.description ?? '', status: project.status,
      currency: project.currency, notes: project.notes ?? '',
      sections: (project.sections ?? []).map((s: any) => ({
        name: s.name, description: s.description ?? '', amount: s.amount,
        due_date: s.due_date?.slice(0,10) ?? '', start_time: s.start_time ?? '', end_time: s.end_time ?? '', status: s.status ?? 'pending',
      })),
    } : { status: 'draft', currency: 'EUR', sections: [] },
  });

  const { fields, append, remove } = useFieldArray({ control, name: 'sections' });
  const sections = watch('sections') ?? [];
  const total = sections.reduce((a, s) => a + (Number(s.amount) || 0), 0);
  const fmt = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: watch('currency') || 'EUR' }).format(n);

  const [kind, setKind] = useState<ProjectKind>('client');
  const [training, setTraining] = useState<TrainingData>(emptyTraining);
  const [clientError, setClientError] = useState(false);
  const isTraining = kind === 'training';

  const save = useMutation({
    mutationFn: (data: FormData) => api.post('/projects', {
      ...data, client_id: isTraining ? null : (data.client_id || null), kind,
      ...(isTraining ? { training } : {}),
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['projects'] }); onClose(); },
  });

  return (
    <div className="fixed inset-0 bg-black/50 flex items-start justify-center z-50 p-4 overflow-y-auto">
      <div className="card p-6 w-full max-w-4xl my-4">
        <div className="flex justify-between items-center mb-5">
          <h2 className="font-bold text-gray-900 text-lg">Nuevo proyecto</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={20}/></button>
        </div>
        <form onSubmit={handleSubmit(d => { if (!isTraining && !d.client_id) { setClientError(true); return; } setClientError(false); save.mutate(d); })} className="space-y-4">
          <KindSelector value={kind} onChange={setKind}/>
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className="label">{isTraining ? 'Nombre de la formación *' : 'Nombre del proyecto *'}</label>
              <input {...register('name')} className="input" placeholder={isTraining ? 'Ej: Claude para directivos' : 'Ej: Renovación oficina central'} />
              {errors.name && <p className="text-red-500 text-xs mt-1">Campo obligatorio</p>}
            </div>
            {!isTraining && (
            <div>
              <label className="label">Cliente *</label>
              <select {...register('client_id')} className="input">
                <option value="">Selecciona…</option>
                {(clients ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {clientError && !isTraining && <p className="text-red-500 text-xs mt-1">Selecciona un cliente</p>}
            </div>
            )}
            <div>
              <label className="label">Estado</label>
              <select {...register('status')} className="input">
                <option value="draft">Borrador</option>
                <option value="active">Activo</option>
                <option value="completed">Completado</option>
                <option value="cancelled">Cancelado</option>
              </select>
            </div>
            <div>
              <label className="label">Moneda</label>
              <select {...register('currency')} className="input">
                {['EUR','USD','GBP','MXN'].map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Fecha de inicio</label>
              <input {...register('start_date')} type="date" className="input"/>
            </div>
            <div>
              <label className="label">Fecha de fin</label>
              <input {...register('end_date')} type="date" className="input"/>
            </div>
            <div className="col-span-2">
              <label className="label">Descripción</label>
              <textarea {...register('description')} rows={2} className="input resize-none" />
            </div>
          </div>

          {isTraining && <TrainingFields value={training} onChange={setTraining} currency={watch('currency') || 'EUR'}/>}

          {/* Apartados / Secciones */}
          <div>
            <div className="flex justify-between items-center mb-2">
              <label className="label mb-0">{isTraining ? 'Sesiones (día y hora de cada una)' : 'Apartados del proyecto'}</label>
              <button type="button" onClick={() => append({ name: '', amount: 0 })} className="btn-ghost text-xs py-1 px-3">
                <Plus size={13}/> {isTraining ? 'Añadir sesión' : 'Añadir apartado'}
              </button>
            </div>
            {fields.length === 0 ? (
              <div className="border-2 border-dashed border-gray-100 rounded-xl p-6 text-center text-sm text-gray-400">
                Sin apartados — el proyecto es un bloque único
              </div>
            ) : (
              <div className="space-y-3">
                {fields.map((field, idx) => (
                  <div key={field.id} className="p-4 bg-gray-50 rounded-xl space-y-3">
                    <div className="flex items-start gap-3">
                      <span className="mt-7 w-6 h-6 rounded-full bg-white border border-gray-200 text-xs font-semibold text-gray-500 flex items-center justify-center shrink-0">{idx + 1}</span>
                      <label className="block flex-[2] min-w-0">
                        <span className="block text-[11px] font-semibold text-gray-500 mb-1">Nombre del apartado o sesión</span>
                        <input {...register(`sections.${idx}.name`)} className="input py-1.5 text-sm" placeholder="Ej: Sesión 1"/>
                      </label>
                      <label className="block flex-[3] min-w-0">
                        <span className="block text-[11px] font-semibold text-gray-500 mb-1">Descripción</span>
                        <input {...register(`sections.${idx}.description`)} className="input py-1.5 text-sm" placeholder="Opcional"/>
                      </label>
                      <button type="button" onClick={() => remove(idx)} aria-label="Quitar apartado"
                        className="mt-7 p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded shrink-0"><Minus size={15}/></button>
                    </div>
                    <div className="flex flex-wrap items-end gap-3 pl-9">
                      <label className="block">
                        <span className="block text-[11px] font-semibold text-gray-500 mb-1">Día</span>
                        <input {...register(`sections.${idx}.due_date`)} type="date" className="input py-1.5 text-sm" style={{ width: 160 }}/>
                      </label>
                      <label className="block">
                        <span className="block text-[11px] font-semibold text-gray-500 mb-1">Hora de inicio</span>
                        <input {...register(`sections.${idx}.start_time`)} type="time" className="input py-1.5 text-sm" style={{ width: 130 }}/>
                      </label>
                      <label className="block">
                        <span className="block text-[11px] font-semibold text-gray-500 mb-1">Hora de fin</span>
                        <input {...register(`sections.${idx}.end_time`)} type="time" className="input py-1.5 text-sm" style={{ width: 130 }}/>
                      </label>
                      <label className="block">
                        <span className="block text-[11px] font-semibold text-gray-500 mb-1">Importe</span>
                        <input {...register(`sections.${idx}.amount`)} type="number" min="0" step="0.01"
                          className="input py-1.5 text-sm text-right font-mono" style={{ width: 120 }} placeholder="0.00"/>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {fields.length > 0 && (
              <div className="flex justify-end mt-2 text-sm font-semibold" style={{ color: 'var(--primary)' }}>
                Total: {fmt(total)}
              </div>
            )}
          </div>

          <div>
            <label className="label">Notas internas</label>
            <textarea {...register('notes')} rows={2} className="input resize-none" />
          </div>
          {save.isError && (
            <p className="text-sm text-red-600">
              {(() => { const m = (save.error as any)?.response?.data?.message; return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido guardar el proyecto.'); })()}
            </p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="btn-ghost">Cancelar</button>
            <button type="submit" disabled={isSubmitting || save.isPending} className="btn-primary">
              {save.isPending ? 'Guardando…' : isTraining ? 'Crear formación' : 'Crear proyecto'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function ProjectsPage() {
  const navigate = useNavigate();
  const [view, setView] = useState<'list' | 'calendar'>(() => (localStorage.getItem('projects_view') === 'calendar' ? 'calendar' : 'list'));
  const changeView = (v: 'list' | 'calendar') => { setView(v); localStorage.setItem('projects_view', v); };
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'' | 'client' | 'training'>('');
  const [page, setPage]     = useState(1);
  const [newModal, setNewModal] = useState(false);
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['projects', page, search, kindFilter],
    queryFn: () => api.get('/projects', { params: { page, limit: 20, search, ...(kindFilter ? { kind: kindFilter } : {}) } }).then(r => r.data),
  });

  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/projects/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['projects'] }),
  });

  const projects: Project[] = data?.data ?? [];
  const total: number = data?.total ?? 0;

  return (
    <div className="p-6">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Proyectos</h1>
          <p className="text-sm text-gray-500 mt-0.5">{total} proyecto{total !== 1 ? 's' : ''}</p>
        </div>
        <div className="flex gap-2">
          <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden text-sm" role="group" aria-label="Vista">
            {([['list', 'Lista'], ['calendar', 'Calendario']] as const).map(([k, label]) => (
              <button key={k} type="button" onClick={() => changeView(k)} aria-pressed={view === k}
                className={`px-3 py-1.5 ${view === k ? 'font-semibold text-white' : 'text-gray-600 hover:bg-gray-50'}`}
                style={view === k ? { background: 'var(--primary)' } : undefined}>
                {label}
              </button>
            ))}
          </div>
          <button className="btn-primary" onClick={() => setNewModal(true)}>
            <Plus size={16}/> Nuevo proyecto
          </button>
        </div>
      </div>

      {view === 'calendar' ? <ProjectsCalendar/> : (<>
      {kindFilter !== 'client' && <TrainingsPanel/>}
      <div className="flex gap-2 mb-3" role="group" aria-label="Tipo de proyecto">
        {([['', 'Todos'], ['client', 'De clientes'], ['training', 'Formaciones']] as const).map(([k, label]) => (
          <button key={k || 'all'} type="button" aria-pressed={kindFilter === k} onClick={() => { setKindFilter(k); setPage(1); }}
            className={`text-sm px-3 py-1.5 rounded-full border ${kindFilter === k ? 'font-semibold text-white border-transparent' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
            style={kindFilter === k ? { background: 'var(--primary)' } : undefined}>
            {label}
          </button>
        ))}
      </div>
      <div className="relative mb-4 max-w-sm">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
        <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
          className="input pl-9" placeholder="Buscar proyectos…"/>
      </div>

      <div className="space-y-3">
        {isLoading ? [...Array(3)].map((_,i) => (
          <div key={i} className="card p-4 animate-pulse"><div className="h-4 bg-gray-100 rounded w-1/3 mb-2"/><div className="h-3 bg-gray-100 rounded w-1/4"/></div>
        )) : projects.length === 0 ? (
          <div className="card p-12 text-center text-gray-400 text-sm">{kindFilter === 'training' ? 'Sin formaciones. Pulsa «Nuevo proyecto» y elige «Formación propia».' : 'Sin proyectos. ¡Crea el primero!'}</div>
        ) : projects.map(p => (
          <div key={p.id}
            className="card p-4 hover:shadow-md transition-shadow cursor-pointer"
            onClick={() => navigate(`/projects/${p.id}`)}>
            <div className="flex items-center justify-between">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-3 mb-1.5">
                  <h3 className="font-semibold text-gray-900 truncate">{p.name}</h3>
                  {(p as any).kind === 'training' && (
                    <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 inline-flex items-center gap-1">
                      <GraduationCap size={12}/> Formación
                    </span>
                  )}
                  <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${STATUS_COLORS[p.status]}`}>
                    {STATUS_LABELS[p.status] ?? p.status}
                  </span>
                </div>
                <div className="flex items-center gap-4 text-sm text-gray-500">
                  {(p as any).kind === 'training' ? (<>
                    <span>{MODALITY_LABELS[(p as any).training?.modality] ?? 'Presencial'}{(p as any).training?.location ? ` · ${(p as any).training.location}` : ''}</span>
                    <span>{p.sections?.length ?? 0} {p.sections?.length === 1 ? 'sesión' : 'sesiones'}</span>
                    <span>{trainingEconomics(trainingFrom((p as any).training)).attendees}{Number((p as any).training?.capacity) ? ` de ${(p as any).training.capacity}` : ''} inscritos</span>
                  </>) : (<>
                    <span>{(p as any).client?.name}</span>
                    <span>{p.sections?.length ?? 0} apartados</span>
                  </>)}
                  <span>
                    {(p as any).start_date || (p as any).end_date
                      ? `${(p as any).start_date ? formatDate((p as any).start_date) : '—'} → ${(p as any).end_date ? formatDate((p as any).end_date) : '—'}`
                      : 'Sin fechas'}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-3 ml-4 flex-shrink-0" onClick={e => e.stopPropagation()}>
                {(p as any).kind === 'training' ? (
                  <div className="text-right">
                    <div className="font-mono font-bold text-gray-900">{Number((p as any).training?.price) > 0 ? formatCurrency(Number((p as any).training.price), p.currency) : 'Gratuita'}</div>
                    {Number((p as any).training?.price) > 0 && <div className="text-xs text-gray-400">por asistente</div>}
                    {(() => { const ec = trainingEconomics(trainingFrom((p as any).training)); const planned = ec.attendees === 0 && ec.capacity > 0; const pr = planned ? ec.fullProfit : ec.profit; return (
                      <div className={`text-xs font-semibold mt-0.5 ${pr < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{planned ? 'Beneficio neto previsto' : 'Beneficio neto'}: {formatCurrency(pr, p.currency)}</div>
                    ); })()}
                  </div>
                ) : <div className="font-mono font-bold text-gray-900">{formatCurrency(p.total_amount, p.currency)}</div>}
                <button onClick={() => confirm('¿Eliminar proyecto?') && del.mutate(p.id)}
                  className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded"><Trash2 size={15}/></button>
              </div>
            </div>
            {p.sections?.length > 0 && (p as any).kind !== 'training' && (
              <div className="mt-3 pt-3 border-t border-gray-50 flex gap-2 flex-wrap">
                {p.sections.slice(0,4).map((s: any) => (
                  <span key={s.id ?? s.name} className="text-xs bg-gray-50 text-gray-500 px-2 py-1 rounded border border-gray-100">
                    {s.name} · {formatCurrency(s.amount, p.currency)}
                  </span>
                ))}
                {p.sections.length > 4 && <span className="text-xs text-gray-400 px-2 py-1">+{p.sections.length - 4} más</span>}
              </div>
            )}
          </div>
        ))}
      </div>

      {total > 20 && (
        <div className="mt-4 flex items-center justify-between">
          <p className="text-xs text-gray-500">{(page-1)*20+1}–{Math.min(page*20,total)} de {total}</p>
          <div className="flex gap-2">
            <button disabled={page===1} onClick={() => setPage(p=>p-1)} className="btn-ghost text-xs py-1 px-3 disabled:opacity-40">Anterior</button>
            <button disabled={page*20>=total} onClick={() => setPage(p=>p+1)} className="btn-ghost text-xs py-1 px-3 disabled:opacity-40">Siguiente</button>
          </div>
        </div>
      )}

      </>)}

      {newModal && <ProjectModal onClose={() => { setNewModal(false); qc.invalidateQueries({ queryKey: ['projects'] }); }}/>}
    </div>
  );
}
