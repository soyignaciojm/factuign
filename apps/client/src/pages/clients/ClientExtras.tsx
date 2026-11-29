import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatDate, formatDateTime, formatCurrency, STATUS_LABELS } from '@/lib/utils';
import { Sparkles, StickyNote, Trash2, Loader2, Plus, CalendarDays, ClipboardList, FolderOpen, GraduationCap, Video, Mail, RefreshCw, Paperclip } from 'lucide-react';

const ISO = /^\d{4}-\d{2}-\d{2}/;
const shortDate = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('es-ES', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
};

/* ── Informes de reunión del cliente + lo que viene ──────────── */
export function ClientMeetingReports({ clientId }: { clientId: string }) {
  const navigate = useNavigate();
  const { data, isLoading } = useQuery({
    queryKey: ['client-reports', clientId],
    queryFn: () => api.get('/reports', { params: { client_id: clientId, limit: 100 } }).then(r => r.data),
  });

  const reports: any[] = (data?.data ?? [])
    .filter((r: any) => r.full_analysis?.kind === 'meeting')
    .sort((a: any, b: any) => String(b.full_analysis.meeting_date || b.created_at).localeCompare(String(a.full_analysis.meeting_date || a.created_at)));

  // De un vistazo: fechas futuras de todas las reuniones con este cliente.
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = reports
    .flatMap(r => (r.full_analysis.next_dates ?? []).map((d: any) => ({ ...d, reportId: r.id })))
    .filter((d: any) => ISO.test(d.date ?? '') && d.date.slice(0, 10) >= today)
    .sort((a: any, b: any) => a.date.localeCompare(b.date))
    .slice(0, 6);

  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 mb-4">
        <ClipboardList size={14} className="text-gray-400"/>
        <h3 className="font-semibold text-gray-900 text-sm">Informes de reunión</h3>
        <span className="text-xs text-gray-400">{reports.length}</span>
        <button onClick={() => navigate(`/quotes/report?client=${clientId}`)} className="btn-ghost text-xs py-1.5 px-3 ml-auto">
          <Sparkles size={13}/> Nuevo informe
        </button>
      </div>

      {isLoading ? <Loader2 className="animate-spin text-gray-300" size={18}/> : reports.length === 0 ? (
        <p className="text-sm text-gray-400">Todavía no hay informes de reuniones con este cliente.</p>
      ) : (
        <>
          {upcoming.length > 0 && (
            <div className="rounded-xl bg-gray-50 border border-gray-100 p-3 mb-4">
              <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-2">Próximas fechas</p>
              <ul className="space-y-1.5">
                {upcoming.map((d: any, i: number) => (
                  <li key={i} className="flex items-baseline gap-3 text-sm">
                    <span className="font-semibold text-gray-900 w-28 shrink-0 flex items-center gap-1.5">
                      <CalendarDays size={12} className="text-gray-400"/> {shortDate(d.date)}
                    </span>
                    <Link to={`/quotes/report/${d.reportId}`} className="text-gray-700 hover:underline flex-1 min-w-0">{d.what}</Link>
                    {d.who && <span className="text-xs text-gray-400 shrink-0">{d.who}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <ul className="divide-y divide-gray-50">
            {reports.map(r => {
              const a = r.full_analysis;
              const tasks = (a.responsibilities ?? []).reduce((n: number, p: any) => n + (p.tasks?.length ?? 0), 0);
              return (
                <li key={r.id}>
                  <Link to={`/quotes/report/${r.id}`} className="block py-3 hover:bg-gray-50 -mx-2 px-2 rounded-lg">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-sm font-semibold text-gray-900 truncate">{a.title || 'Reunión sin título'}</p>
                      <span className="text-xs text-gray-400 shrink-0">
                        {ISO.test(a.meeting_date ?? '') ? formatDate(a.meeting_date) : formatDate(r.created_at)}
                      </span>
                    </div>
                    <p className="text-sm text-gray-600 mt-1 line-clamp-2">{a.summary}</p>
                    <p className="text-xs text-gray-400 mt-1">
                      {(a.decisions ?? []).length} acuerdos · {tasks} tareas asignadas · {(a.next_dates ?? []).length} fechas
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/* ── Proyectos del cliente ───────────────────────────────────── */
const PROJECT_COLORS: Record<string, string> = {
  draft: 'bg-gray-100 text-gray-600', active: 'bg-blue-50 text-blue-700',
  completed: 'bg-emerald-50 text-emerald-700', cancelled: 'bg-red-50 text-red-600',
};

/* ── Correos del cliente (leídos del buzón del negocio) ───── */
export function ClientEmails({ clientId }: { clientId: string }) {
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const { data, isLoading } = useQuery<{ ready: boolean; emails: any[] }>({
    queryKey: ['client-emails', clientId],
    queryFn: () => api.get(`/email-inbox/client/${clientId}`).then(r => r.data),
  });
  const sync = useMutation({
    mutationFn: () => api.post('/email-inbox/sync', { client_id: clientId }).then(r => r.data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['client-emails', clientId] }); qc.invalidateQueries({ queryKey: ['client-summary', clientId] }); },
  });
  const removeEmail = useMutation({
    mutationFn: (id: string) => api.delete(`/email-inbox/client-email/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['client-emails', clientId] }); qc.invalidateQueries({ queryKey: ['client-summary', clientId] }); },
  });
  if (isLoading) return null;
  const emails = data?.emails ?? [];

  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 mb-3">
        <Mail size={14} className="text-gray-400"/>
        <h3 className="font-semibold text-gray-900 text-sm">Correos</h3>
        <span className="text-xs text-gray-400">{emails.length}</span>
        {data?.ready && (
          <button type="button" onClick={() => sync.mutate()} disabled={sync.isPending} className="btn-ghost text-xs py-1.5 px-3 ml-auto">
            <RefreshCw size={12} className={sync.isPending ? 'animate-spin' : ''}/> {sync.isPending ? 'Buscando…' : 'Buscar correos'}
          </button>
        )}
      </div>
      {sync.data && !sync.data.ok && <p className="text-xs text-red-600 mb-2" role="alert">{sync.data.error}</p>}
      {sync.data?.ok && <p className="text-xs text-gray-500 mb-2">{sync.data.saved ? `${sync.data.saved} ${sync.data.saved === 1 ? 'correo nuevo' : 'correos nuevos'}.` : 'No hay correos nuevos.'}</p>}

      {!data?.ready ? (
        <p className="text-sm text-gray-400">Los correos todavía no están activados: falta crear su tabla en la base de datos.</p>
      ) : emails.length === 0 ? (
        <p className="text-sm text-gray-400">No hay correos de este cliente en el buzón. Se buscan por su dirección de correo.</p>
      ) : (
        <ul className="divide-y divide-gray-50">
          {emails.map(e => {
            const open = openId === e.id;
            return (
              <li key={e.id} className="py-2.5">
                <button type="button" onClick={() => setOpenId(open ? null : e.id)} aria-expanded={open} className="w-full text-left">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-semibold text-gray-900 truncate">{e.subject || '(sin asunto)'}</p>
                    <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full shrink-0 ${e.direction === 'in' ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-600'}`}>
                      {e.direction === 'in' ? 'Recibido' : 'Enviado'}
                    </span>
                  </div>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {formatDateTime(e.sent_at)}{e.attachments?.length ? ' · ' : ''}
                    {e.attachments?.length ? <><Paperclip size={11} className="inline -mt-0.5"/> {e.attachments.length}</> : null}
                  </p>
                  {!open && <p className="text-sm text-gray-600 mt-1 line-clamp-2">{e.snippet}</p>}
                </button>
                {open && (
                  <div className="mt-2 rounded-lg bg-gray-50 border border-gray-100 p-3">
                    <p className="text-xs text-gray-500 mb-2 break-words">De: {e.from_addr} · Para: {e.to_addr}</p>
                    <p className="text-sm text-gray-800 whitespace-pre-wrap break-words">{e.body || e.snippet}</p>
                    {e.attachments?.length > 0 && (
                      <p className="text-xs text-gray-500 mt-3">Adjuntos (están en el buzón, aquí solo el nombre): {e.attachments.map((a: any) => a.name).join(', ')}</p>
                    )}
                    <button type="button" disabled={removeEmail.isPending} className="btn-ghost text-xs py-1 px-2 text-red-600 mt-3"
                      onClick={() => window.confirm('¿Quitar este correo de la ficha? En tu buzón no se borra.') && removeEmail.mutate(e.id)}>
                      <Trash2 size={12}/> Quitar de la ficha
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ── Videollamadas del cliente ────────────────────────────── */
export function ClientCalls({ clientId }: { clientId: string }) {
  const { data: list = [], isLoading } = useQuery<any[]>({
    queryKey: ['client-calls', clientId],
    queryFn: () => api.get('/google-calendar/appointments', { params: { client_id: clientId } }).then(r => r.data ?? []),
  });
  const qc = useQueryClient();
  const refresh = useMutation({
    mutationFn: (id: string) => api.post(`/google-calendar/appointments/${id}/brief`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['client-calls', clientId] }),
  });
  if (isLoading || list.length === 0) return null;
  const TYPE: Record<string, [string, string]> = { formacion: ['Formación', 'bg-violet-100 text-violet-700'], proyecto: ['Proyecto', 'bg-blue-100 text-blue-700'], otro: ['Otro motivo', 'bg-gray-100 text-gray-600'] };
  const STATUS: Record<string, [string, string]> = {
    confirmed: ['Confirmada', 'bg-emerald-100 text-emerald-700'], pending_confirmation: ['Sin confirmar', 'bg-amber-100 text-amber-700'],
    cancelled: ['Cancelada', 'bg-gray-100 text-gray-500'], rescheduled: ['Cambiada', 'bg-gray-100 text-gray-500'],
  };
  const fmt = (iso: string) => new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 mb-3">
        <Video size={14} className="text-gray-400"/>
        <h3 className="font-semibold text-gray-900 text-sm">Videollamadas</h3>
        <span className="text-xs text-gray-400">{list.length}</span>
      </div>
      <ul className="divide-y divide-gray-50">
        {list.map(c => {
          const end = Date.parse(c.ends_at ?? c.starts_at);
          const past = end < Date.now();
          const live = !['cancelled', 'rescheduled'].includes(c.status);
          const [label, cls] = past && c.status === 'confirmed' ? ['Realizada', 'bg-gray-100 text-gray-600'] : (STATUS[c.status] ?? [c.status, 'bg-gray-100 text-gray-600']);
          return (
            <li key={c.id} className="py-3">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-gray-900 truncate">{c.subject || 'Videollamada'}</p>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full shrink-0 ${cls}`}>{label}</span>
              </div>
              <p className="text-xs text-gray-400 mt-0.5">{fmt(c.starts_at)}</p>
              {c.brief ? (() => {
                const b = c.brief;
                const rows: [string, string][] = b.type === 'formacion'
                  ? [['Qué formación', b.what], ['Para cuántos', b.people], ['Dirigida a', b.need], ['Presupuesto', b.budget], ['Para cuándo', b.deadline], ['Empresa', b.company]]
                  : [['Tipo de proyecto', b.what], ['Qué necesita', b.need], ['Para cuándo', b.deadline], ['Presupuesto estimado', b.budget], ['Empresa', b.company]];
                const [tLabel, tCls] = TYPE[b.type] ?? TYPE.otro;
                return (
                  <div className="mt-2 rounded-lg bg-gray-50 border border-gray-100 p-3">
                    <div className="flex items-start gap-2">
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${tCls}`}>{tLabel}</span>
                      {b.summary && <p className="text-sm text-gray-700">{b.summary}</p>}
                    </div>
                    <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
                      {rows.filter(([, v]) => v).map(([label, v]) => (
                        <div key={label}>
                          <dt className="text-[11px] uppercase tracking-wide text-gray-400">{label}</dt>
                          <dd className="text-sm text-gray-800 break-words">{v}</dd>
                        </div>
                      ))}
                    </dl>
                    {b.missing?.length > 0 && (
                      <p className="text-xs text-amber-700 mt-2">Sin saber todavía: {b.missing.join(', ')}.</p>
                    )}
                  </div>
                );
              })() : c.conversation_id && (
                <p className="text-xs text-gray-400 mt-2">Aún no hay resumen del motivo de esta reunión.</p>
              )}
              <div className="flex flex-wrap gap-2 mt-2">
                {!past && live && c.meet_link && <a href={c.meet_link} target="_blank" rel="noopener noreferrer" className="btn-ghost text-xs py-1 px-2"><Video size={12}/> Entrar a la videollamada</a>}
                {c.report_id && <Link to={`/quotes/report/${c.report_id}`} className="btn-ghost text-xs py-1 px-2"><ClipboardList size={12}/> Ver informe de reunión</Link>}
                {past && live && !c.report_id && (
                  <Link to={`/quotes/report?client=${clientId}&date=${new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(c.starts_at))}`} className="btn-ghost text-xs py-1 px-2">
                    <Sparkles size={12}/> Crear informe de reunión
                  </Link>
                )}
                {c.conversation_id && <Link to={`/whatsapp?conv=${c.conversation_id}`} className="btn-ghost text-xs py-1 px-2">Ver conversación</Link>}
                {c.conversation_id && (
                  <button type="button" onClick={() => refresh.mutate(c.id)} disabled={refresh.isPending} className="btn-ghost text-xs py-1 px-2">
                    {refresh.isPending && refresh.variables === c.id ? <Loader2 size={12} className="animate-spin"/> : <Sparkles size={12}/>} {c.brief ? 'Actualizar resumen' : 'Preparar resumen'}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ── Formaciones que ha hecho el cliente ──────────────────── */
export function ClientTrainings({ clientId }: { clientId: string }) {
  const { data: list = [], isLoading } = useQuery<any[]>({
    queryKey: ['client-trainings', clientId],
    queryFn: () => api.get(`/projects/client-trainings/${clientId}`).then(r => r.data ?? []),
  });
  if (isLoading || list.length === 0) return null;
  const last = list.find(t => t.state === 'done');
  const MOD: Record<string, string> = { presencial: 'Presencial', online: 'Online', mixta: 'Presencial y online' };

  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 mb-1">
        <GraduationCap size={14} className="text-gray-400"/>
        <h3 className="font-semibold text-gray-900 text-sm">Formaciones</h3>
        <span className="text-xs text-gray-400">{list.length}</span>
      </div>
      <p className="text-xs text-gray-500 mb-3">
        {last ? <>Última realizada: <strong className="text-gray-700">{last.name}</strong>{last.date ? ` (${formatDate(last.date)})` : ''}.</> : 'Todavía no ha hecho ninguna; está apuntado a la siguiente.'}
        {' '}El agente de WhatsApp tiene en cuenta este historial.
      </p>
      <ul className="divide-y divide-gray-50">
        {list.map(t => (
          <li key={t.id}>
            <Link to={`/projects/${t.id}`} className="block py-2.5 hover:bg-gray-50 -mx-2 px-2 rounded-lg">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-gray-900 truncate">{t.name}</p>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full shrink-0 ${t.state === 'done' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'}`}>
                  {t.state === 'done' ? 'Realizada' : 'Inscrito'}
                </span>
              </div>
              <p className="text-xs text-gray-400 mt-0.5">
                {[t.date ? formatDate(t.date) : 'Sin fecha', MOD[t.modality] ?? 'Presencial', t.location || null,
                  t.invoice ? `${t.invoice.number} · ${formatCurrency(t.invoice.total, t.invoice.currency)} · ${STATUS_LABELS[t.invoice.status] ?? t.invoice.status}` : null,
                ].filter(Boolean).join(' · ')}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ClientProjects({ clientId }: { clientId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['client-projects', clientId],
    queryFn: () => api.get('/projects', { params: { client_id: clientId, limit: 100 } }).then(r => r.data),
  });
  const projects: any[] = data?.data ?? [];

  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 mb-4">
        <FolderOpen size={14} className="text-gray-400"/>
        <h3 className="font-semibold text-gray-900 text-sm">Proyectos</h3>
        <span className="text-xs text-gray-400">{projects.length}</span>
        <Link to="/projects" className="btn-ghost text-xs py-1.5 px-3 ml-auto"><Plus size={13}/> Nuevo proyecto</Link>
      </div>

      {isLoading ? <Loader2 className="animate-spin text-gray-300" size={18}/> : projects.length === 0 ? (
        <p className="text-sm text-gray-400">Este cliente todavía no tiene proyectos.</p>
      ) : (
        <ul className="divide-y divide-gray-50">
          {projects.map(p => {
            const sections: any[] = Array.isArray(p.sections) ? p.sections : [];
            const done = sections.filter(s => s.status === 'completed' || s.status === 'done').length;
            return (
              <li key={p.id}>
                <Link to={`/projects/${p.id}`} className="block py-3 hover:bg-gray-50 -mx-2 px-2 rounded-lg">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-semibold text-gray-900 truncate">{p.name}</p>
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full shrink-0 ${PROJECT_COLORS[p.status] ?? 'bg-gray-100 text-gray-600'}`}>
                      {STATUS_LABELS[p.status] ?? p.status}
                    </span>
                  </div>
                  {p.description && <p className="text-sm text-gray-600 mt-1 line-clamp-2">{p.description}</p>}
                  <p className="text-xs text-gray-400 mt-1">
                    {[
                      p.total_amount != null ? formatCurrency(Number(p.total_amount), p.currency ?? 'EUR') : null,
                      sections.length ? `${done} de ${sections.length} fases terminadas` : null,
                      p.start_date || p.end_date
                        ? `${p.start_date ? formatDate(p.start_date) : '—'} → ${p.end_date ? formatDate(p.end_date) : '—'}`
                        : 'Sin fechas',
                    ].filter(Boolean).join(' · ')}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ── Notas del cliente (con fecha) ───────────────────────────── */
interface Note { id: string; text: string; created_at: string; }

export function ClientNotes({ client }: { client: any }) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const notes: Note[] = Array.isArray(client.custom_data?.notas) ? client.custom_data.notas : [];

  const save = useMutation({
    mutationFn: (next: Note[]) => api.put(`/clients/${client.id}`, { custom_data: { ...(client.custom_data ?? {}), notas: next } }),
    onSuccess: () => { setText(''); qc.invalidateQueries({ queryKey: ['client', client.id] }); },
  });

  const add = () => {
    const t = text.trim();
    if (!t) return;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    save.mutate([{ id, text: t, created_at: new Date().toISOString() }, ...notes]);
  };

  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 mb-3">
        <StickyNote size={14} className="text-amber-400"/>
        <h3 className="font-semibold text-gray-900 text-sm">Notas</h3>
        <span className="text-xs text-gray-400">{notes.length}</span>
      </div>

      <div className="flex gap-2 items-start">
        <textarea value={text} onChange={e => setText(e.target.value)} rows={2} className="input text-sm flex-1 resize-y"
          placeholder="Escribe una nota sobre este cliente…" aria-label="Nueva nota"
          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) add(); }}/>
        <button onClick={add} disabled={!text.trim() || save.isPending} className="btn-primary text-sm disabled:opacity-40 shrink-0">
          {save.isPending ? <Loader2 size={14} className="animate-spin"/> : <Plus size={14}/>} Guardar
        </button>
      </div>
      {save.isError && <p className="text-xs text-red-500 mt-1">No se ha podido guardar la nota. Inténtalo de nuevo.</p>}

      {notes.length > 0 && (
        <ul className="mt-4 space-y-3">
          {notes.map(n => (
            <li key={n.id} className="group flex gap-3 border-l-2 border-amber-200 pl-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-700 whitespace-pre-wrap">{n.text}</p>
                <p className="text-xs text-gray-400 mt-0.5">{formatDateTime(n.created_at)}</p>
              </div>
              <button type="button" aria-label="Eliminar nota" disabled={save.isPending}
                onClick={() => window.confirm('¿Eliminar esta nota?') && save.mutate(notes.filter(x => x.id !== n.id))}
                className="p-1 text-gray-300 hover:text-red-500 shrink-0 self-start">
                <Trash2 size={13}/>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
