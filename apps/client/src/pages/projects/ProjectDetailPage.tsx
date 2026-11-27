import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api } from '@/lib/api';
import { formatCurrency, formatDate, statusBadgeClass, STATUS_LABELS } from '@/lib/utils';
import type { Project, Invoice } from '@/types';
import TrainingStudents from './TrainingStudents';
import { trainingEconomics, KindSelector, TrainingFields, TrainingEconomics, trainingFrom, MODALITY_LABELS, type ProjectKind, type TrainingData } from './TrainingFields';
import {
  ArrowLeft, Edit2, Trash2, Save, X, Plus, Minus,
  FileText, ClipboardList, CheckCircle, Circle, Clock, Ban, GraduationCap, Bot,
} from 'lucide-react';

/* ── Sección status helpers ─────────────────────────────── */
const SECTION_STATUS = {
  pending:     { label: 'Pendiente',   icon: Circle,       cls: 'text-gray-400' },
  in_progress: { label: 'En curso',    icon: Clock,        cls: 'text-blue-500' },
  completed:   { label: 'Completado',  icon: CheckCircle,  cls: 'text-emerald-500' },
  cancelled:   { label: 'Cancelado',   icon: Ban,          cls: 'text-red-400' },
};

const PROJECT_STATUS_COLORS: Record<string, string> = {
  draft: 'bg-gray-100 text-gray-600',
  active: 'bg-blue-100 text-blue-700',
  completed: 'bg-emerald-100 text-emerald-700',
  cancelled: 'bg-red-100 text-red-700',
};

/* ── Edit modal (reutiliza mismo form que lista) ────────── */
const sectionSchema = z.object({
  id:          z.string().optional(),
  name:        z.string().min(1),
  description: z.string().optional(),
  amount:      z.coerce.number().min(0),
  due_date:    z.string().optional(),
  start_time:  z.string().optional(),
  end_time:    z.string().optional(),
  status:      z.string().optional(),
});
const editSchema = z.object({
  client_id:   z.string().optional(),
  name:        z.string().min(1),
  description: z.string().optional(),
  status:      z.enum(['draft', 'active', 'completed', 'cancelled']),
  currency:    z.string().default('EUR'),
  notes:       z.string().optional(),
  start_date:  z.string().optional(),
  end_date:    z.string().optional(),
  sections:    z.array(sectionSchema).default([]),
});
type EditForm = z.infer<typeof editSchema>;

function EditModal({ project, onClose }: { project: Project; onClose: () => void }) {
  const qc = useQueryClient();
  const { register, handleSubmit, control, watch, formState: { errors } } = useForm<EditForm>({
    resolver: zodResolver(editSchema) as any,
    defaultValues: {
      client_id: project.client_id ?? '', name: project.name,
      description: project.description ?? '', status: project.status,
      currency: project.currency, notes: project.notes ?? '',
      start_date: (project as any).start_date?.slice(0, 10) ?? '', end_date: (project as any).end_date?.slice(0, 10) ?? '',
      sections: (project.sections ?? []).map((s: any) => ({
        id: s.id, name: s.name, description: s.description ?? '',
        amount: s.amount, due_date: s.due_date?.slice(0, 10) ?? '', start_time: s.start_time ?? '', end_time: s.end_time ?? '',
        status: s.status ?? 'pending',
      })),
    },
  });

  const { data: clientOptions } = useQuery<{ id: string; name: string }[]>({
    queryKey: ['clients-all'],
    queryFn: () => api.get('/clients?limit=100').then(r => r.data?.data ?? []),
  });

  const { fields, append, remove } = useFieldArray({ control, name: 'sections' });
  const sections = watch('sections') ?? [];
  const total = sections.reduce((a, s) => a + (Number(s.amount) || 0), 0);
  const currency = watch('currency') || 'EUR';
  const fmt = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency }).format(n);

  const [kind, setKind] = useState<ProjectKind>((project as any).kind === 'training' ? 'training' : 'client');
  const [training, setTraining] = useState<TrainingData>(() => trainingFrom((project as any).training));
  const [clientError, setClientError] = useState(false);
  const isTraining = kind === 'training';

  const save = useMutation({
    mutationFn: (data: EditForm) => api.put(`/projects/${project.id}`, {
      ...data, client_id: isTraining ? null : (data.client_id || null), kind,
      ...(isTraining ? { training } : {}),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['project', project.id] });
      qc.invalidateQueries({ queryKey: ['projects'] });
      onClose();
    },
  });

  return (
    <div className="fixed inset-0 bg-black/50 flex items-start justify-center z-50 p-4 overflow-y-auto">
      <div className="card p-6 w-full max-w-4xl my-4">
        <div className="flex justify-between items-center mb-5">
          <h2 className="font-bold text-gray-900 text-lg">Editar proyecto</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={20}/></button>
        </div>
        <form onSubmit={handleSubmit(d => { if (!isTraining && !d.client_id) { setClientError(true); return; } setClientError(false); save.mutate(d); })} className="space-y-4">
          <KindSelector value={kind} onChange={setKind}/>
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className="label">Nombre *</label>
              <input {...register('name')} className="input"/>
              {errors.name && <p className="text-red-500 text-xs mt-1">Campo obligatorio</p>}
            </div>
            {!isTraining && (
            <div className="col-span-2">
              <label className="label">Cliente</label>
              <select {...register('client_id')} className="input">
                <option value="">Selecciona…</option>
                {/* El cliente actual siempre está, aunque la lista aún no haya cargado */}
                {project.client_id && !(clientOptions ?? []).some(c => c.id === project.client_id) && (
                  <option value={project.client_id}>{(project as any).client?.name ?? 'Cliente actual'}</option>
                )}
                {(clientOptions ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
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
                {['EUR','USD','GBP','MXN','COP','ARS'].map(c => <option key={c}>{c}</option>)}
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
              <textarea {...register('description')} rows={2} className="input resize-none"/>
            </div>
          </div>

          {isTraining && <TrainingFields value={training} onChange={setTraining} currency={currency}/>}

          {/* Secciones */}
          <div>
            <div className="flex justify-between items-center mb-2">
              <label className="label mb-0">{isTraining ? 'Sesiones (día y hora de cada una)' : 'Apartados'}</label>
              <button type="button" onClick={() => append({ name: '', amount: 0, status: 'pending' })}
                className="btn-ghost text-xs py-1 px-3"><Plus size={13}/> Añadir</button>
            </div>
            {fields.length === 0 ? (
              <div className="border-2 border-dashed border-gray-100 rounded-xl p-4 text-center text-xs text-gray-400">
                Sin apartados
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
                      <label className="block">
                        <span className="block text-[11px] font-semibold text-gray-500 mb-1">Estado</span>
                        <select {...register(`sections.${idx}.status`)} className="input py-1.5 text-sm" style={{ width: 140 }}>
                          <option value="pending">Pendiente</option>
                          <option value="in_progress">En curso</option>
                          <option value="completed">Completado</option>
                          <option value="cancelled">Cancelado</option>
                        </select>
                      </label>
                    </div>
                  </div>
                ))}
                <div className="flex justify-end text-sm font-semibold" style={{ color: 'var(--primary)' }}>
                  Total: {fmt(total)}
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="label">Notas internas</label>
            <textarea {...register('notes')} rows={2} className="input resize-none"/>
          </div>
          {save.isError && (
            <p className="text-sm text-red-600">
              {(() => { const m = (save.error as any)?.response?.data?.message; return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido guardar el proyecto.'); })()}
            </p>
          )}

          {save.isError && <p className="text-red-500 text-sm">Error al guardar.</p>}
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="btn-ghost">Cancelar</button>
            <button type="submit" disabled={save.isPending} className="btn-primary">
              {save.isPending ? 'Guardando…' : 'Guardar cambios'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ── Progress bar ───────────────────────────────────────── */
function ProgressBar({ sections }: { sections: any[] }) {
  if (!sections?.length) return null;
  const completed = sections.filter(s => s.status === 'completed').length;
  const inProgress = sections.filter(s => s.status === 'in_progress').length;
  const pct = Math.round((completed / sections.length) * 100);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs text-gray-500">
        <span>{completed} de {sections.length} apartados completados</span>
        <span className="font-semibold">{pct}%</span>
      </div>
      <div className="h-2 bg-gray-100 rounded-full overflow-hidden flex">
        <div className="h-full bg-emerald-400 transition-all duration-500" style={{ width: `${pct}%` }}/>
        <div className="h-full bg-blue-300 transition-all duration-500"
          style={{ width: `${Math.round((inProgress / sections.length) * 100)}%` }}/>
      </div>
      <div className="flex gap-3 text-xs text-gray-400">
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-400 inline-block"/>Completado</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-300 inline-block"/>En curso</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-gray-200 inline-block"/>Pendiente</span>
      </div>
    </div>
  );
}

/* ── Estado del proyecto: cambio directo desde la cabecera ── */
function ProjectStatusSelect({ projectId, status }: { projectId: string; status: string }) {
  const qc = useQueryClient();
  const update = useMutation({
    mutationFn: (next: string) => api.put(`/projects/${projectId}`, { status: next }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['project', projectId] });
      qc.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (e: any) => {
      const m = e?.response?.data?.message;
      alert(`No se ha podido cambiar el estado: ${Array.isArray(m) ? m.join(' ') : (m ?? 'error desconocido')}`);
    },
  });
  return (
    <select value={status} disabled={update.isPending} onChange={e => update.mutate(e.target.value)}
      aria-label="Estado del proyecto"
      className={`text-xs font-medium pl-2 pr-6 py-0.5 rounded-full border-0 cursor-pointer ${PROJECT_STATUS_COLORS[status] ?? ''}`}>
      <option value="draft">Borrador</option>
      <option value="active">Activo</option>
      <option value="completed">Completado</option>
      <option value="cancelled">Cancelado</option>
    </select>
  );
}

/* ── Section status quick-toggle ────────────────────────── */
function SectionStatusToggle({ section, projectId }: { section: any; projectId: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  const update = useMutation({
    mutationFn: (status: string) => api.get(`/projects/${projectId}`).then(r => {
      const project = r.data;
      // Solo se envían las fases y solo con sus campos editables: el servidor rechaza cualquier otro campo
      // (antes se mandaba el proyecto entero, con id, cliente, fechas de alta…, y siempre devolvía error).
      const sections = (project.sections ?? []).map((s: any) => ({
        id: s.id, name: s.name, description: s.description ?? '', amount: Number(s.amount) || 0,
        due_date: s.due_date ?? '', start_time: s.start_time ?? '', end_time: s.end_time ?? '',
        status: s.id === section.id ? status : (s.status ?? 'pending'),
      }));
      return api.put(`/projects/${projectId}`, { sections });
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['project', projectId] });
      qc.invalidateQueries({ queryKey: ['projects'] });
      setOpen(false);
    },
    onError: (e: any) => {
      const m = e?.response?.data?.message;
      alert(`No se ha podido cambiar el estado: ${Array.isArray(m) ? m.join(' ') : (m ?? 'error desconocido')}`);
    },
  });

  const current = SECTION_STATUS[section.status as keyof typeof SECTION_STATUS] ?? SECTION_STATUS.pending;
  const Icon = current.icon;

  return (
    <div className="relative">
      <button onClick={() => setOpen(o => !o)}
        className={`flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full border border-current/20 hover:bg-gray-50 ${current.cls}`}>
        <Icon size={12}/> {current.label}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)}/>
          <div className="absolute left-0 top-8 z-20 bg-white border border-gray-100 rounded-xl shadow-lg p-1 min-w-[140px]">
            {Object.entries(SECTION_STATUS).map(([key, { label, icon: SIcon, cls }]) => (
              <button key={key} onClick={() => update.mutate(key)}
                className={`w-full flex items-center gap-2 px-3 py-1.5 text-xs rounded-lg hover:bg-gray-50 ${cls} ${section.status === key ? 'font-bold' : ''}`}>
                <SIcon size={12}/> {label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* ── Main detail page ───────────────────────────────────── */
export default function ProjectDetailPage() {
  const { id }    = useParams<{ id: string }>();
  const navigate  = useNavigate();
  const qc        = useQueryClient();
  const [editing, setEditing] = useState(false);

  const { data: project, isLoading } = useQuery<Project>({
    queryKey: ['project', id],
    queryFn: () => api.get(`/projects/${id}`).then(r => r.data),
    enabled: !!id,
  });

  const { data: docsData } = useQuery<{ data: Invoice[] }>({
    queryKey: ['project-docs', id],
    queryFn: () => api.get('/invoices', { params: { project_id: id, limit: 100 } }).then(r => r.data),
    enabled: !!id,
  });

  const del = useMutation({
    mutationFn: () => api.delete(`/projects/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['projects'] }); navigate('/projects'); },
  });

  if (isLoading) return (
    <div className="p-6 space-y-4 max-w-4xl mx-auto">
      {[...Array(4)].map((_, i) => (
        <div key={i} className="card p-5 animate-pulse"><div className="h-4 bg-gray-100 rounded w-1/3"/></div>
      ))}
    </div>
  );

  if (!project) return (
    <div className="p-6 text-center text-gray-400">Proyecto no encontrado</div>
  );

  const sections: any[] = project.sections ?? [];
  const isTraining = (project as any).kind === 'training';
  const training = trainingFrom((project as any).training);
  // En una formación las sesiones no llevan importe: no se enseña un «0,00 €» en cada una.
  const hideAmounts = isTraining && !Number(project.total_amount);
  const docs: Invoice[] = docsData?.data ?? [];
  const invoices = docs.filter(d => d.type === 'invoice');
  const quotes   = docs.filter(d => d.type === 'quote');
  const completedAmount = sections
    .filter(s => s.status === 'completed')
    .reduce((a, s) => a + (s.amount || 0), 0);

  return (
    <div className="p-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-start gap-3 mb-6">
        <button onClick={() => navigate('/projects')} className="btn-ghost py-1.5 px-3 text-sm mt-0.5 shrink-0">
          <ArrowLeft size={15}/>
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-bold text-gray-900 truncate">{project.name}</h1>
            <ProjectStatusSelect projectId={project.id} status={project.status}/>
            {isTraining && (
              <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 inline-flex items-center gap-1">
                <GraduationCap size={12}/> Formación
              </span>
            )}
          </div>
          <p className="text-sm text-gray-400 mt-0.5">
            {[isTraining ? `${MODALITY_LABELS[training.modality] ?? 'Presencial'}${training.location ? ` · ${training.location}` : ''}` : '', (project as any).client?.name, project.description].filter(Boolean).join(' · ')}
          </p>
          <p className="text-sm text-gray-600 mt-1">
            {(project as any).start_date || (project as any).end_date ? (
              <>
                Inicio: <strong>{(project as any).start_date ? formatDate((project as any).start_date) : 'sin fijar'}</strong>
                {' · '}Fin: <strong>{(project as any).end_date ? formatDate((project as any).end_date) : 'sin fijar'}</strong>
              </>
            ) : <span className="text-gray-400">Sin fecha de inicio ni de fin</span>}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="text-right mr-2">
            {isTraining ? (<>
              <div className="font-mono font-bold text-lg text-gray-900">{Number(training.price) > 0 ? formatCurrency(Number(training.price), project.currency) : 'Gratuita'}</div>
              <div className="text-xs text-gray-400">{Number(training.price) > 0 ? 'por asistente' : 'sin coste'}</div>
            </>) : (<>
              <div className="font-mono font-bold text-lg text-gray-900">{formatCurrency(project.total_amount, project.currency)}</div>
              <div className="text-xs text-gray-400">total del proyecto</div>
            </>)}
          </div>
          <button onClick={() => setEditing(true)} className="btn-ghost py-1.5 px-3 text-sm">
            <Edit2 size={15}/> Editar
          </button>
          <button onClick={() => confirm('¿Eliminar este proyecto?') && del.mutate()}
            className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg">
            <Trash2 size={15}/>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-6">
        {/* Col izquierda: secciones + notas */}
        <div className="col-span-2 space-y-5">

          {isTraining && (
            <div className="card p-5 space-y-4">
              <h2 className="font-semibold text-gray-900 text-sm">Cuentas de la formación</h2>
              <TrainingEconomics training={training} currency={project.currency}/>
              {training.expenses.length > 0 && (
                <ul className="text-sm divide-y divide-gray-50 border-t border-gray-100 pt-1">
                  {training.expenses.map((e, i) => (
                    <li key={i} className="flex justify-between py-1.5 text-gray-600">
                      <span className="truncate">{e.concept || 'Gasto'}</span>
                      <span className="font-mono ml-3">{formatCurrency(Number(e.amount) || 0, project.currency)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {isTraining && (
            <TrainingStudents projectId={project.id} projectName={project.name} price={Number(training.price) || 0}
              currency={project.currency} capacity={Number(training.capacity) || 0}/>
          )}

          {isTraining && (
            <div className="card p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-semibold text-gray-900 text-sm flex items-center gap-2"><Bot size={16} className="text-emerald-600"/> Lo que sabe el agente de WhatsApp</h2>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${training.agent_enabled ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                  {!training.agent_enabled ? 'No la ofrece' : training.agent_can_enroll ? 'La ofrece e inscribe él solo' : 'La ofrece'}
                </span>
              </div>
              {[['A quién va dirigida', training.audience], ['Características', training.features], ['Enlace de inscripción', training.signup_url], ['Instrucciones para el agente', training.agent_notes]]
                .filter(([, v]) => v).map(([label, v]) => (
                  <div key={label}>
                    <p className="text-[11px] uppercase tracking-wide text-gray-400">{label}</p>
                    <p className="text-sm text-gray-700 whitespace-pre-wrap break-words mt-0.5">{v}</p>
                  </div>
                ))}
              {!training.audience && !training.features && !training.agent_notes && (
                <p className="text-sm text-gray-400">Aún no le has dado contexto. Pulsa Editar para contarle a quién va dirigida, qué incluye y cómo venderla.</p>
              )}
            </div>
          )}

          {/* Progreso */}
          {sections.length > 0 && !isTraining && (
            <div className="card p-5">
              <h2 className="font-semibold text-gray-900 text-sm mb-4">Progreso general</h2>
              <ProgressBar sections={sections}/>
              <div className="grid grid-cols-3 gap-3 mt-4 text-center">
                <div className="bg-gray-50 rounded-xl p-3">
                  <div className="font-mono font-bold text-gray-900">{formatCurrency(completedAmount, project.currency)}</div>
                  <div className="text-xs text-gray-400 mt-0.5">cobrado/completado</div>
                </div>
                <div className="bg-gray-50 rounded-xl p-3">
                  <div className="font-mono font-bold text-gray-900">{formatCurrency(project.total_amount - completedAmount, project.currency)}</div>
                  <div className="text-xs text-gray-400 mt-0.5">pendiente</div>
                </div>
                <div className="bg-gray-50 rounded-xl p-3">
                  <div className="font-mono font-bold text-gray-900">{formatDate(project.created_at)}</div>
                  <div className="text-xs text-gray-400 mt-0.5">fecha inicio</div>
                </div>
              </div>
            </div>
          )}

          {/* Apartados */}
          <div className="card p-5">
            <h2 className="font-semibold text-gray-900 text-sm mb-4">
              {isTraining ? 'Sesiones' : 'Apartados'} <span className="text-gray-400 font-normal ml-1">({sections.length})</span>
            </h2>
            {sections.length === 0 ? (
              <div className="border-2 border-dashed border-gray-100 rounded-xl p-8 text-center text-sm text-gray-400">
                Sin apartados — edita el proyecto para añadirlos
              </div>
            ) : (
              <div className="space-y-2">
                {sections.map((s: any) => (
                  <div key={s.id ?? s.name} className="flex items-center gap-3 p-3 rounded-xl hover:bg-gray-50 group">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm text-gray-900">{s.name}</span>
                        {s.due_date && (
                          <span className="text-xs text-gray-400">
                            · {formatDate(s.due_date)}
                            {s.start_time ? ` · ${s.start_time}${s.end_time ? `–${s.end_time}` : ''}` : ''}
                          </span>
                        )}
                      </div>
                      {s.description && <p className="text-xs text-gray-400 mt-0.5 truncate">{s.description}</p>}
                    </div>
                    <SectionStatusToggle section={s} projectId={id!}/>
                    {!hideAmounts && (
                      <div className="font-mono text-sm font-semibold text-gray-700 text-right min-w-[80px]">
                        {formatCurrency(s.amount, project.currency)}
                      </div>
                    )}
                  </div>
                ))}
{!hideAmounts && (
                <div className="flex justify-between items-center pt-3 border-t border-gray-100 px-3">
                  <span className="text-xs text-gray-400">Total</span>
                  <span className="font-mono font-bold" style={{ color: 'var(--primary)' }}>
                    {formatCurrency(project.total_amount, project.currency)}
                  </span>
                </div>
                )}
              </div>
            )}
          </div>

          {/* Notas */}
          {project.notes && (
            <div className="card p-5">
              <h2 className="font-semibold text-gray-900 text-sm mb-2">Notas internas</h2>
              <p className="text-sm text-gray-600 whitespace-pre-wrap">{project.notes}</p>
            </div>
          )}
        </div>

        {/* Col derecha: documentos vinculados */}
        <div className="space-y-5">
          {/* Facturas */}
          <div className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-gray-900 text-sm flex items-center gap-1.5">
                <FileText size={14}/> {isTraining ? 'Facturas de la formación' : 'Facturas'}
              </h2>
              <span className="text-xs text-gray-400">{invoices.length}</span>
            </div>
            {invoices.length > 0 && (() => {
              const live = invoices.filter(i => i.status !== 'cancelled');
              const sum = (l: Invoice[]) => l.reduce((a, i) => a + (Number(i.total) || 0), 0);
              const paid = live.filter(i => i.status === 'paid');
              return (
                <div className="grid grid-cols-3 gap-2 mb-3 text-center">
                  {([['Facturado', sum(live), 'text-gray-900'], ['Cobrado', sum(paid), 'text-emerald-700'], ['Pendiente', sum(live) - sum(paid), 'text-amber-700']] as const).map(([label, v, tone]) => (
                    <div key={label} className="rounded-lg bg-gray-50 border border-gray-100 px-1 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-gray-400">{label}</p>
                      <p className={`font-mono font-semibold text-xs mt-0.5 ${tone}`}>{formatCurrency(v, project.currency)}</p>
                    </div>
                  ))}
                </div>
              );
            })()}
            {invoices.length === 0 ? (
              <p className="text-xs text-gray-400 text-center py-3">{isTraining ? 'Aún no hay facturas: se crean al añadir cada alumno.' : 'Sin facturas vinculadas'}</p>
            ) : (
              <div className="space-y-2">
                {invoices.map(inv => (
                  <div key={inv.id} className="flex items-center justify-between gap-2 py-1.5 border-b border-gray-50 last:border-0">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold text-gray-700 truncate">{inv.invoice_number}</p>
                      <p className="text-xs text-gray-400 truncate">{isTraining && (inv as any).client?.name ? (inv as any).client.name : formatDate(inv.created_at)}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono text-xs font-bold">{formatCurrency(inv.total, inv.currency)}</p>
                      <span className={`text-xs ${statusBadgeClass(inv.status)}`}>{STATUS_LABELS[inv.status]}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Presupuestos (en una formación no hay) */}
          {!isTraining && (
          <div className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-gray-900 text-sm flex items-center gap-1.5">
                <ClipboardList size={14}/> Presupuestos
              </h2>
              <span className="text-xs text-gray-400">{quotes.length}</span>
            </div>
            {quotes.length === 0 ? (
              <p className="text-xs text-gray-400 text-center py-3">Sin presupuestos vinculados</p>
            ) : (
              <div className="space-y-2">
                {quotes.map(q => (
                  <div key={q.id} className="flex items-center justify-between gap-2 py-1.5 border-b border-gray-50 last:border-0">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold text-gray-700 truncate">{q.invoice_number}</p>
                      <p className="text-xs text-gray-400">{formatDate(q.created_at)}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono text-xs font-bold">{formatCurrency(q.total, q.currency)}</p>
                      <span className={`text-xs ${statusBadgeClass(q.status)}`}>{STATUS_LABELS[q.status]}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          )}

          {/* Info rápida */}
          <div className="card p-5 space-y-3 text-sm">
            <h2 className="font-semibold text-gray-900 text-sm">Información</h2>
            <div className="flex justify-between text-gray-600">
              <span className="text-gray-400">{isTraining ? 'Inscritos' : 'Cliente'}</span>
              <span className="font-medium truncate ml-2">{isTraining ? `${trainingEconomics(training).attendees} ${trainingEconomics(training).attendees === 1 ? 'inscrito' : 'inscritos'}` : ((project as any).client?.name ?? '—')}</span>
            </div>
            <div className="flex justify-between text-gray-600">
              <span className="text-gray-400">Moneda</span>
              <span>{project.currency}</span>
            </div>
            <div className="flex justify-between text-gray-600">
              <span className="text-gray-400">Creado</span>
              <span>{formatDate(project.created_at)}</span>
            </div>
            {project.updated_at !== project.created_at && (
              <div className="flex justify-between text-gray-600">
                <span className="text-gray-400">Actualizado</span>
                <span>{formatDate(project.updated_at)}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {editing && <EditModal project={project} onClose={() => setEditing(false)}/>}
    </div>
  );
}
