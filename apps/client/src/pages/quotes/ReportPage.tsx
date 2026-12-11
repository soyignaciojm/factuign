import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ArrowLeft, Sparkles, Loader2, Download, Pencil, Save, X, Plus, Trash2, Users, CalendarDays, Send, Video, Check as CheckIcon } from 'lucide-react';

interface MeetingReport {
  kind: 'meeting';
  title: string;
  meeting_date: string;
  participants: { name: string; role: string }[];
  summary: string;
  key_points: string[];
  decisions: string[];
  execution: { step: string; detail: string; owner: string; when: string }[];
  responsibilities: { participant: string; tasks: { task: string; due: string; done?: boolean; done_at?: string }[] }[];
  sent?: { at: string; to: string[] }[];
  next_dates: { date: string; what: string; who: string }[];
  open_questions: string[];
}

function errorText(e: any, fallback: string): string {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(' ') : (typeof m === 'string' ? m : fallback);
}

/** Fechas ISO → texto en español (una fecha sola, completa; dentro de un texto o rango, abreviada). */
function niceDate(v: string): string {
  const text = String(v ?? '');
  const fmt = (iso: string, long: boolean) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('es-ES', long
      ? { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
      : { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
  };
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return fmt(text, true);
  return text.replace(/\d{4}-\d{2}-\d{2}/g, iso => fmt(iso, false));
}

/* ── Nuevo informe: pegar la transcripción ───────────────────── */
function NewReport() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [transcription, setTranscription] = useState('');
  const [params] = useSearchParams();
  const [clientId, setClientId] = useState(params.get('client') ?? '');
  const [meetingDate, setMeetingDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(params.get('date') ?? '') ? params.get('date')! : '');

  const { data: clients } = useQuery({
    queryKey: ['clients-options'],
    queryFn: () => api.get('/clients', { params: { limit: 200 } }).then(r => r.data?.data ?? []),
  });

  const create = useMutation({
    mutationFn: () => api.post('/reports/meeting', {
      transcription, client_id: clientId || undefined, meeting_date: meetingDate || undefined,
    }, { timeout: 180000 }).then(r => r.data),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['reports-list'] }); navigate(`/quotes/report/${r.id}`, { replace: true }); },
  });

  const tooShort = transcription.trim().length < 200;

  return (
    <div className="p-6 max-w-3xl">
      <button onClick={() => navigate('/quotes/reports')} className="btn-ghost text-sm mb-4"><ArrowLeft size={14}/> Informes</button>
      <h1 className="text-xl font-bold text-gray-900">Nuevo informe de reunión</h1>
      <p className="text-sm text-gray-500 mt-0.5 mb-5">
        Pega la transcripción de la videollamada. El informe recoge los datos más importantes, cómo se va a ejecutar,
        qué aporta cada participante y las próximas fechas.
      </p>

      <div className="card p-5 space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="label" htmlFor="mr-client">Cliente</label>
            <select id="mr-client" value={clientId} onChange={e => setClientId(e.target.value)} className="input">
              <option value="">Sin cliente</option>
              {(clients ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <p className="text-xs text-gray-400 mt-1">El informe aparecerá en la ficha de este cliente.</p>
          </div>
          <div>
            <label className="label" htmlFor="mr-date">Fecha de la reunión</label>
            <input id="mr-date" type="date" value={meetingDate} onChange={e => setMeetingDate(e.target.value)} className="input"/>
          </div>
        </div>

        <div>
          <label className="label" htmlFor="mr-text">Transcripción</label>
          <textarea id="mr-text" value={transcription} onChange={e => setTranscription(e.target.value)}
            className="input min-h-[320px] font-mono text-xs leading-relaxed"
            placeholder="Pega aquí la transcripción completa, con el nombre de quien habla en cada intervención si lo tienes."/>
          <p className="text-xs text-gray-400 mt-1">
            {transcription.length.toLocaleString('es-ES')} caracteres.
            {' '}Con la fecha puesta, «el martes» o «en dos semanas» se convierten en fechas concretas.
          </p>
        </div>

        {create.isError && <p className="text-sm text-red-600">{errorText(create.error, 'No se ha podido generar el informe. Inténtalo de nuevo.')}</p>}

        <div className="flex items-center gap-3">
          <button onClick={() => create.mutate()} disabled={tooShort || create.isPending} className="btn-primary disabled:opacity-40">
            {create.isPending ? <Loader2 size={15} className="animate-spin"/> : <Sparkles size={15}/>}
            {create.isPending ? 'Generando el informe…' : 'Generar informe'}
          </button>
          {create.isPending && <span className="text-xs text-gray-400">Suele tardar entre 20 segundos y un minuto.</span>}
        </div>
      </div>
    </div>
  );
}

/* ── Enviar el informe por correo ────────────────────────────── */
function SendModal({ id, defaultTo, onClose }: { id: string; defaultTo: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [to, setTo] = useState(defaultTo);
  const [message, setMessage] = useState('Hola,\n\nOs paso el informe de la reunión con los acuerdos, lo que aporta cada uno y las próximas fechas.\n\nUn saludo,\nIgnacio');
  const send = useMutation({
    mutationFn: () => api.post(`/reports/meeting/${id}/send`, { to: to.split(/[,;\s]+/).filter(Boolean), message }, { timeout: 90000 }).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['report', id] }),
  });
  const list = to.split(/[,;\s]+/).filter(Boolean);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-lg" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-gray-900">Enviar el informe por correo</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar"><X size={18}/></button>
        </div>
        {send.isSuccess ? (
          <>
            <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg px-3 py-3">
              Enviado a {send.data.sent_to.join(', ')}{send.data.with_pdf ? ', con el PDF adjunto.' : '. El PDF no se pudo generar y ha ido sin adjunto.'}
            </p>
            <div className="flex justify-end mt-4"><button onClick={onClose} className="btn-primary">Cerrar</button></div>
          </>
        ) : (
          <>
            <label className="label" htmlFor="send-to">Para</label>
            <textarea id="send-to" value={to} onChange={e => setTo(e.target.value)} rows={2} className="input text-sm"
              placeholder="correo1@empresa.com, correo2@empresa.com"/>
            <p className="text-xs text-gray-400 mt-1 mb-3">Separa las direcciones con comas. {list.length} {list.length === 1 ? 'destinatario' : 'destinatarios'}.</p>
            <label className="label" htmlFor="send-msg">Mensaje</label>
            <textarea id="send-msg" value={message} onChange={e => setMessage(e.target.value)} rows={6} className="input text-sm"/>
            <p className="text-xs text-gray-400 mt-1">Debajo del mensaje van el resumen, los acuerdos, las tareas de cada uno y las fechas. El informe completo se adjunta en PDF.</p>
            {send.isError && <p className="text-sm text-red-600 mt-2">{errorText(send.error, 'No se ha podido enviar. Inténtalo de nuevo.')}</p>}
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={onClose} className="btn-ghost">Cancelar</button>
              <button onClick={() => send.mutate()} disabled={!list.length || send.isPending} className="btn-primary disabled:opacity-40">
                {send.isPending ? <Loader2 size={14} className="animate-spin"/> : <Send size={14}/>} {send.isPending ? 'Enviando…' : 'Enviar'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ── Piezas de la vista ──────────────────────────────────────── */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card p-5">
      <h2 className="text-sm font-bold uppercase tracking-wide mb-3" style={{ color: 'var(--primary)' }}>{title}</h2>
      {children}
    </section>
  );
}

function ListEditor({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  return (
    <textarea className="input min-h-[110px] text-sm" placeholder={placeholder}
      value={value.join('\n')} onChange={e => onChange(e.target.value.split('\n'))}/>
  );
}

const clean = (r: MeetingReport): MeetingReport => ({
  ...r,
  key_points: r.key_points.map(s => s.trim()).filter(Boolean),
  decisions: r.decisions.map(s => s.trim()).filter(Boolean),
  open_questions: r.open_questions.map(s => s.trim()).filter(Boolean),
  participants: r.participants.filter(p => p.name.trim()),
  execution: r.execution.filter(e => e.step.trim() || e.detail.trim()),
  next_dates: r.next_dates.filter(d => d.date.trim() || d.what.trim()),
  responsibilities: r.responsibilities
    .map(p => ({ ...p, tasks: p.tasks.filter(t => t.task.trim()) }))
    .filter(p => p.participant.trim() || p.tasks.length),
});

/* ── Informe guardado ────────────────────────────────────────── */
function ViewReport({ id }: { id: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<MeetingReport | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [clientId, setClientId] = useState<string>('');
  const [sending, setSending] = useState(false);

  const { data: clients } = useQuery({
    queryKey: ['clients-options'],
    queryFn: () => api.get('/clients', { params: { limit: 200 } }).then(r => r.data?.data ?? []),
    enabled: editing,
  });

  const toggleTask = useMutation({
    mutationFn: (v: { p: number; t: number; done: boolean }) => api.put(`/reports/meeting/${id}/task`, v),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['report', id] }); qc.invalidateQueries({ queryKey: ['dashboard-agenda'] }); },
  });

  const { data, isLoading, isError } = useQuery({
    queryKey: ['report', id],
    queryFn: () => api.get(`/reports/${id}`).then(r => r.data),
  });

  const report: MeetingReport | null = data?.full_analysis?.kind === 'meeting' ? data.full_analysis : null;
  useEffect(() => { if (report && !editing) { setDraft(report); setClientId(data?.client_id ?? ''); } }, [report, editing, data?.client_id]);

  const save = useMutation({
    mutationFn: () => api.put(`/reports/meeting/${id}`, { report: clean(draft!), client_id: clientId || null }).then(r => r.data),
    onSuccess: () => { setEditing(false); qc.invalidateQueries({ queryKey: ['report', id] }); qc.invalidateQueries({ queryKey: ['reports-list'] }); qc.invalidateQueries({ queryKey: ['client-reports'] }); },
  });

  const pdf = useMutation({
    mutationFn: () => api.get(`/reports/meeting/${id}/pdf`, { timeout: 60000 }).then(r => r.data),
    onSuccess: (f: { data: string; mimeType: string; filename: string }) => {
      const bytes = Uint8Array.from(atob(f.data), c => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: f.mimeType }));
      const a = document.createElement('a'); a.href = url; a.download = f.filename; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    },
  });

  if (isLoading) return <div className="p-6"><Loader2 className="animate-spin text-gray-300" size={22}/></div>;
  if (isError || !data) return <div className="p-6 text-sm text-gray-500">No se ha encontrado el informe.</div>;
  if (!report || !draft) {
    return (
      <div className="p-6 max-w-2xl">
        <button onClick={() => navigate('/quotes/reports')} className="btn-ghost text-sm mb-4"><ArrowLeft size={14}/> Informes</button>
        <p className="text-sm text-gray-600">Este informe es del formato antiguo (propuesta económica) y ya no se puede abrir aquí.</p>
      </div>
    );
  }

  const r = editing ? draft : report;
  const set = (patch: Partial<MeetingReport>) => setDraft(d => ({ ...d!, ...patch }));

  return (
    <div className="p-6 max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button onClick={() => navigate('/quotes/reports')} className="btn-ghost text-sm"><ArrowLeft size={14}/> Informes</button>
        <div className="flex gap-2">
          {editing ? (
            <>
              <button onClick={() => { setEditing(false); setDraft(report); }} className="btn-ghost text-sm"><X size={14}/> Cancelar</button>
              <button onClick={() => save.mutate()} disabled={save.isPending} className="btn-primary text-sm disabled:opacity-40">
                {save.isPending ? <Loader2 size={14} className="animate-spin"/> : <Save size={14}/>} Guardar cambios
              </button>
            </>
          ) : (
            <>
              <button onClick={() => setEditing(true)} className="btn-ghost text-sm"><Pencil size={14}/> Editar</button>
              <button onClick={() => setSending(true)} className="btn-ghost text-sm"><Send size={14}/> Enviar por correo</button>
              <button onClick={() => pdf.mutate()} disabled={pdf.isPending} className="btn-primary text-sm disabled:opacity-40">
                {pdf.isPending ? <Loader2 size={14} className="animate-spin"/> : <Download size={14}/>} Descargar PDF
              </button>
            </>
          )}
        </div>
      </div>
      {save.isError && <p className="text-sm text-red-600">{errorText(save.error, 'No se han podido guardar los cambios.')}</p>}
      {pdf.isError && <p className="text-sm text-red-600">{errorText(pdf.error, 'No se ha podido generar el PDF.')}</p>}

      <header className="card p-5">
        <p className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--primary)' }}>Informe de reunión</p>
        {editing ? (
          <div className="grid sm:grid-cols-[1fr_200px_180px] gap-3 mt-2">
            <input className="input font-semibold" value={r.title} onChange={e => set({ title: e.target.value })} aria-label="Título"/>
            <select className="input" value={clientId} onChange={e => setClientId(e.target.value)} aria-label="Cliente">
              <option value="">Sin cliente</option>
              {(clients ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <input className="input" type="date" value={/^\d{4}-\d{2}-\d{2}$/.test(r.meeting_date) ? r.meeting_date : ''}
              onChange={e => set({ meeting_date: e.target.value })} aria-label="Fecha de la reunión"/>
          </div>
        ) : (
          <>
            <h1 className="text-xl font-bold text-gray-900 mt-1">{r.title}</h1>
            <p className="text-sm text-gray-500 mt-1">
              {r.meeting_date ? niceDate(r.meeting_date) : 'Sin fecha'}
              {' · '}
              {data.client
                ? <Link to={`/clients/${data.client.id}`} className="underline hover:text-gray-900">{data.client.name}</Link>
                : <span className="text-amber-600">Sin cliente asociado (pulsa Editar para asignarlo)</span>}
              {(r as any).meet?.auto && <span className="inline-flex items-center gap-1 ml-2 text-emerald-700"><Video size={13}/> Traído de Meet</span>}
            </p>
          </>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Users size={14} className="text-gray-400"/>
          {editing ? (
            <textarea className="input text-sm flex-1 min-h-[70px]" aria-label="Participantes, uno por línea"
              placeholder="Uno por línea: Nombre — cargo o empresa"
              value={r.participants.map(p => p.role ? `${p.name} — ${p.role}` : p.name).join('\n')}
              onChange={e => set({ participants: e.target.value.split('\n').map(l => { const [name, ...rest] = l.split('—'); return { name: name.trim(), role: rest.join('—').trim() }; }) })}/>
          ) : r.participants.length ? r.participants.map((p, i) => (
            <span key={i} className="text-xs bg-gray-100 text-gray-700 rounded-full px-2.5 py-1">
              <strong className="font-semibold">{p.name}</strong>{p.role ? ` · ${p.role}` : ''}
            </span>
          )) : <span className="text-xs text-gray-400">Participantes no identificados</span>}
        </div>
      </header>

      <Section title="En resumen">
        {editing
          ? <textarea className="input min-h-[120px] text-sm" value={r.summary} onChange={e => set({ summary: e.target.value })}/>
          : <div className="text-sm text-gray-700 space-y-2">{r.summary.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)}</div>}
      </Section>

      <div className="grid md:grid-cols-2 gap-4">
        <Section title="Lo que hemos acordado">
          {editing ? <ListEditor value={r.key_points} onChange={v => set({ key_points: v })} placeholder="Un dato por línea, con el formato «Etiqueta: valor»"/>
            : r.key_points.length ? <ul className="list-disc pl-5 text-sm text-gray-700 space-y-1">{r.key_points.map((k, i) => <li key={i}>{niceDate(k)}</li>)}</ul>
            : <p className="text-sm text-gray-400">Sin datos destacados.</p>}
        </Section>
        {(editing || r.decisions.length > 0) && (
          <Section title="Acuerdos">
            {editing ? <ListEditor value={r.decisions} onChange={v => set({ decisions: v })} placeholder="Un acuerdo por línea"/>
              : r.decisions.length ? <ul className="list-disc pl-5 text-sm text-gray-700 space-y-1">{r.decisions.map((k, i) => <li key={i}>{k}</li>)}</ul>
              : <p className="text-sm text-gray-400">No se cerró ningún acuerdo.</p>}
          </Section>
        )}
      </div>

      {(editing || r.execution.length > 0) && (
        <Section title="Cómo se va a ejecutar">
          {editing ? (
            <div className="space-y-2">
              {r.execution.map((e, i) => (
                <div key={i} className="grid md:grid-cols-[1fr_2fr_1fr_1fr_auto] gap-2">
                  <input className="input text-sm" placeholder="Paso" value={e.step} onChange={ev => set({ execution: r.execution.map((x, j) => j === i ? { ...x, step: ev.target.value } : x) })}/>
                  <input className="input text-sm" placeholder="Cómo se hace" value={e.detail} onChange={ev => set({ execution: r.execution.map((x, j) => j === i ? { ...x, detail: ev.target.value } : x) })}/>
                  <input className="input text-sm" placeholder="Responsable" value={e.owner} onChange={ev => set({ execution: r.execution.map((x, j) => j === i ? { ...x, owner: ev.target.value } : x) })}/>
                  <input className="input text-sm" placeholder="Cuándo" value={e.when} onChange={ev => set({ execution: r.execution.map((x, j) => j === i ? { ...x, when: ev.target.value } : x) })}/>
                  <button type="button" className="btn-ghost text-red-600 px-2" aria-label="Quitar paso" onClick={() => set({ execution: r.execution.filter((_, j) => j !== i) })}><Trash2 size={14}/></button>
                </div>
              ))}
              <button type="button" className="btn-ghost text-sm" onClick={() => set({ execution: [...r.execution, { step: '', detail: '', owner: '', when: '' }] })}><Plus size={14}/> Añadir paso</button>
            </div>
          ) : r.execution.length ? (
            <ol className="space-y-3">
              {r.execution.map((e, i) => (
                <li key={i} className="flex gap-3">
                  <span className="w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 text-white" style={{ background: 'var(--primary)' }}>{i + 1}</span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900">{e.step}</p>
                    <p className="text-sm text-gray-600">{e.detail}</p>
                    {(e.owner || e.when) && <p className="text-xs text-gray-400 mt-0.5">{[e.owner, niceDate(e.when)].filter(Boolean).join(' · ')}</p>}
                  </div>
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-gray-400">No se concretó cómo se va a ejecutar.</p>}
        </Section>
      )}

      <Section title="Próximos pasos: qué hace cada uno">
        {editing ? (
          <div className="space-y-3">
            {r.responsibilities.map((p, i) => (
              <div key={i} className="border border-gray-100 rounded-xl p-3 space-y-2">
                <div className="flex gap-2">
                  <input className="input text-sm font-semibold" placeholder="Participante" value={p.participant}
                    onChange={ev => set({ responsibilities: r.responsibilities.map((x, j) => j === i ? { ...x, participant: ev.target.value } : x) })}/>
                  <button type="button" className="btn-ghost text-red-600 px-2" aria-label="Quitar participante" onClick={() => set({ responsibilities: r.responsibilities.filter((_, j) => j !== i) })}><Trash2 size={14}/></button>
                </div>
                {p.tasks.map((t, k) => (
                  <div key={k} className="grid grid-cols-[2fr_1fr_auto] gap-2">
                    <input className="input text-sm" placeholder="Qué tiene que aportar" value={t.task}
                      onChange={ev => set({ responsibilities: r.responsibilities.map((x, j) => j === i ? { ...x, tasks: x.tasks.map((y, m) => m === k ? { ...y, task: ev.target.value } : y) } : x) })}/>
                    <input className="input text-sm" placeholder="Para cuándo" value={t.due} type={!t.due || /^\d{4}-\d{2}-\d{2}$/.test(t.due) ? 'date' : 'text'} aria-label="Fecha límite"
                      onChange={ev => set({ responsibilities: r.responsibilities.map((x, j) => j === i ? { ...x, tasks: x.tasks.map((y, m) => m === k ? { ...y, due: ev.target.value } : y) } : x) })}/>
                    <button type="button" className="btn-ghost text-red-600 px-2" aria-label="Quitar tarea"
                      onClick={() => set({ responsibilities: r.responsibilities.map((x, j) => j === i ? { ...x, tasks: x.tasks.filter((_, m) => m !== k) } : x) })}><Trash2 size={14}/></button>
                  </div>
                ))}
                <button type="button" className="btn-ghost text-xs" onClick={() => set({ responsibilities: r.responsibilities.map((x, j) => j === i ? { ...x, tasks: [...x.tasks, { task: '', due: '' }] } : x) })}><Plus size={13}/> Añadir tarea</button>
              </div>
            ))}
            <button type="button" className="btn-ghost text-sm" onClick={() => set({ responsibilities: [...r.responsibilities, { participant: '', tasks: [{ task: '', due: '' }] }] })}><Plus size={14}/> Añadir participante</button>
          </div>
        ) : r.responsibilities.length ? (
          <div className="grid md:grid-cols-2 gap-3">
            {r.responsibilities.map((p, i) => (
              <div key={i} className="border border-gray-100 rounded-xl p-4">
                <p className="text-sm font-semibold text-gray-900 mb-2">{p.participant}</p>
                <ul className="space-y-1.5">
                  {p.tasks.map((t, k) => (
                    <li key={k} className="text-sm text-gray-700 flex gap-2 items-start">
                      <button type="button" disabled={toggleTask.isPending}
                        onClick={() => toggleTask.mutate({ p: i, t: k, done: !t.done })}
                        aria-label={t.done ? `Desmarcar: ${t.task}` : `Marcar como hecha: ${t.task}`} aria-pressed={!!t.done}
                        className={`mt-0.5 w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 ${t.done ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-gray-300 hover:border-emerald-500'}`}>
                        {t.done ? <CheckIcon size={11} strokeWidth={3}/> : null}
                      </button>
                      <span className={t.done ? 'line-through text-gray-400' : ''}>{t.task}{t.due && <span className="text-xs text-gray-400"> — {niceDate(t.due)}</span>}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : <p className="text-sm text-gray-400">No se asignó nada a nadie.</p>}
      </Section>

      <Section title="Fechas clave">
        {editing ? (
          <div className="space-y-2">
            {r.next_dates.map((d, i) => (
              <div key={i} className="grid md:grid-cols-[1fr_2fr_1fr_auto] gap-2">
                <input className="input text-sm" placeholder="Fecha" value={d.date} type={!d.date || /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? 'date' : 'text'} aria-label="Fecha" onChange={ev => set({ next_dates: r.next_dates.map((x, j) => j === i ? { ...x, date: ev.target.value } : x) })}/>
                <input className="input text-sm" placeholder="Qué" value={d.what} onChange={ev => set({ next_dates: r.next_dates.map((x, j) => j === i ? { ...x, what: ev.target.value } : x) })}/>
                <input className="input text-sm" placeholder="Quién" value={d.who} onChange={ev => set({ next_dates: r.next_dates.map((x, j) => j === i ? { ...x, who: ev.target.value } : x) })}/>
                <button type="button" className="btn-ghost text-red-600 px-2" aria-label="Quitar fecha" onClick={() => set({ next_dates: r.next_dates.filter((_, j) => j !== i) })}><Trash2 size={14}/></button>
              </div>
            ))}
            <button type="button" className="btn-ghost text-sm" onClick={() => set({ next_dates: [...r.next_dates, { date: '', what: '', who: '' }] })}><Plus size={14}/> Añadir fecha</button>
          </div>
        ) : r.next_dates.length ? (
          <ul className="divide-y divide-gray-50">
            {r.next_dates.map((d, i) => (
              <li key={i} className="py-2.5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="text-sm font-semibold text-gray-900 flex items-center gap-1.5 w-64 shrink-0">
                  <CalendarDays size={14} className="text-gray-400 shrink-0"/> {niceDate(d.date)}
                </span>
                <span className="text-sm text-gray-700 flex-1 min-w-[200px]">{d.what}</span>
                <span className="text-xs text-gray-400">{d.who || 'Todos'}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-gray-400">No se fijó ninguna fecha.</p>}
      </Section>

      {(editing || r.open_questions.length > 0) && (
        <Section title="Pendiente de resolver">
          {editing ? <ListEditor value={r.open_questions} onChange={v => set({ open_questions: v })} placeholder="Un tema por línea"/>
            : <ul className="list-disc pl-5 text-sm text-gray-700 space-y-1">{r.open_questions.map((k, i) => <li key={i}>{k}</li>)}</ul>}
        </Section>
      )}

      {(report.sent ?? []).length > 0 && (
        <p className="text-xs text-gray-400">
          Enviado por correo: {(report.sent ?? []).slice(-3).map(x => `${new Date(x.at).toLocaleDateString('es-ES')} a ${x.to.join(', ')}`).join(' · ')}
        </p>
      )}

      {sending && <SendModal id={id} defaultTo={data.client?.email ?? ''} onClose={() => setSending(false)}/>}

      <div className="card p-5">
        <button type="button" className="text-sm font-semibold text-gray-600 hover:text-gray-900" aria-expanded={showTranscript}
          onClick={() => setShowTranscript(s => !s)}>
          {showTranscript ? 'Ocultar la transcripción' : 'Ver la transcripción original'}
        </button>
        {showTranscript && <pre className="mt-3 text-xs text-gray-600 whitespace-pre-wrap font-mono max-h-96 overflow-y-auto">{data.transcription}</pre>}
      </div>
    </div>
  );
}

export default function ReportPage() {
  const { id } = useParams();
  return id ? <ViewReport id={id}/> : <NewReport/>;
}
