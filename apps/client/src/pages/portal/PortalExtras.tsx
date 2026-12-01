import { useEffect, useState } from 'react';
import { CheckCircle, Clock, Circle, Loader2, Plus, Send, LifeBuoy, ChevronDown, ChevronUp } from 'lucide-react';
import { formatDate } from '@/lib/utils';

export interface PortalProject {
  id: string; name: string; status: string; start_date: string | null; end_date: string | null;
  progress: number; done: number; total: number; in_progress: number;
  sections: { name: string; status: 'pending' | 'in_progress' | 'completed'; due_date: string | null }[];
}
export interface PortalTicket {
  id: string; number: number; subject: string; status: 'open' | 'answered' | 'closed'; created_at: string; updated_at: string;
  messages: { id: string; from: 'client' | 'team'; text: string; at: string }[];
}

const PROJECT_STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: 'En preparación', cls: 'bg-gray-100 text-gray-600' }, active: { label: 'En marcha', cls: 'bg-blue-100 text-blue-700' },
  completed: { label: 'Terminado', cls: 'bg-emerald-100 text-emerald-700' },
};
const SECTION = {
  pending: { label: 'Pendiente', Icon: Circle, cls: 'text-gray-400', pill: 'bg-gray-100 text-gray-600' },
  in_progress: { label: 'En curso', Icon: Clock, cls: 'text-blue-500', pill: 'bg-blue-100 text-blue-700' },
  completed: { label: 'Completado', Icon: CheckCircle, cls: 'text-emerald-500', pill: 'bg-emerald-100 text-emerald-700' },
};
const TICKET: Record<PortalTicket['status'], { label: string; cls: string }> = {
  open: { label: 'Pendiente de nuestra respuesta', cls: 'bg-amber-100 text-amber-700' },
  answered: { label: 'Respondido', cls: 'bg-emerald-100 text-emerald-700' },
  closed: { label: 'Cerrado', cls: 'bg-gray-100 text-gray-500' },
};
const when = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Estado de los proyectos del cliente: progreso general y en qué punto está cada apartado. Sin importes. */
export function PortalProjects({ projects }: { projects: PortalProject[] }) {
  if (!projects.length) return <div className="bg-white rounded-2xl border border-gray-100 py-16 text-center text-gray-400 text-sm">Todavía no hay ningún proyecto en marcha.</div>;
  return (
    <div className="space-y-5">
      {projects.map(p => {
        const st = PROJECT_STATUS[p.status] ?? PROJECT_STATUS.active;
        const doing = p.total ? Math.round((p.in_progress / p.total) * 100) : 0;
        return (
          <section key={p.id} className="bg-white rounded-2xl border border-gray-100 p-5" aria-label={`Proyecto ${p.name}`}>
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <h2 className="font-bold text-gray-900">{p.name}</h2>
                {(p.start_date || p.end_date) && (
                  <p className="text-xs text-gray-500 mt-0.5">
                    {p.start_date ? `Inicio: ${formatDate(p.start_date)}` : ''}{p.start_date && p.end_date ? ' · ' : ''}{p.end_date ? `Entrega prevista: ${formatDate(p.end_date)}` : ''}
                  </p>
                )}
              </div>
              <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${st.cls}`}>{st.label}</span>
            </div>

            <div className="mt-5">
              <div className="flex items-center justify-between text-xs text-gray-500 mb-1.5">
                <span className="font-semibold text-gray-700">Progreso general</span>
                <span>{p.total ? `${p.done} de ${p.total} apartados completados · ` : ''}<strong className="text-gray-900">{p.progress}%</strong></span>
              </div>
              <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden flex" role="progressbar" aria-valuenow={p.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progreso general">
                <div className="h-full bg-emerald-400" style={{ width: `${p.progress}%` }}/>
                <div className="h-full bg-blue-300" style={{ width: `${doing}%` }}/>
              </div>
              <div className="flex gap-3 text-xs text-gray-400 mt-1.5">
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-400 inline-block"/>Completado</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-300 inline-block"/>En curso</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-gray-200 inline-block"/>Pendiente</span>
              </div>
            </div>

            {p.sections.length > 0 && (
              <ul className="mt-5 divide-y divide-gray-50">
                {p.sections.map((s, i) => {
                  const k = SECTION[s.status];
                  return (
                    <li key={i} className="py-2.5 flex items-center gap-3">
                      <k.Icon size={16} className={`shrink-0 ${k.cls}`} aria-hidden="true"/>
                      <span className={`flex-1 min-w-0 text-sm ${s.status === 'completed' ? 'text-gray-500' : 'text-gray-900 font-medium'}`}>{s.name}</span>
                      {s.due_date && s.status !== 'completed' && <span className="text-xs text-gray-400 shrink-0">{formatDate(s.due_date)}</span>}
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${k.pill}`}>{k.label}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

async function post(path: string, body: unknown) {
  const res = await fetch(`/v1${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => null);
  if (!res.ok) throw new Error(Array.isArray(j?.message) ? j.message.join(' ') : (j?.message ?? 'No se ha podido enviar.'));
  return j?.data ?? j;
}

/** Tickets de soporte del cliente: abrir uno, ver las respuestas y contestar. */
export function PortalTickets({ clientId, tickets, projects, primary, onChange }: { clientId: string; tickets: PortalTicket[]; projects: PortalProject[]; primary: string; onChange: (t: PortalTicket) => void }) {
  const [creating, setCreating] = useState(false);
  const [subject, setSubject] = useState(''); const [message, setMessage] = useState(''); const [projectId, setProjectId] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { setReply(''); setErr(''); }, [open]);

  const create = async () => {
    setErr(''); setBusy(true);
    try { const t = await post(`/portal/c/${clientId}/tickets`, { subject, message, project_id: projectId || undefined }); onChange(t); setCreating(false); setSubject(''); setMessage(''); setProjectId(''); setOpen(t.id); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const send = async (id: string) => {
    setErr(''); setBusy(true);
    try { onChange(await post(`/portal/c/${clientId}/tickets/${id}/reply`, { message: reply })); setReply(''); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-sm text-gray-500">Escríbenos cualquier duda o incidencia y te respondemos aquí. También te avisamos por correo.</p>
        {!creating && <button type="button" onClick={() => { setCreating(true); setErr(''); }} className="inline-flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-xl text-white hover:opacity-90" style={{ background: primary }}><Plus size={15}/> Nuevo ticket</button>}
      </div>

      {creating && (
        <section className="bg-white rounded-2xl border border-gray-100 p-5 space-y-3" aria-label="Nuevo ticket">
          <div>
            <label htmlFor="tk-subject" className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Asunto</label>
            <input id="tk-subject" value={subject} onChange={e => setSubject(e.target.value)} maxLength={200} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm" placeholder="En pocas palabras, ¿de qué se trata?"/>
          </div>
          {projects.length > 0 && (
            <div>
              <label htmlFor="tk-project" className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Proyecto (opcional)</label>
              <select id="tk-project" value={projectId} onChange={e => setProjectId(e.target.value)} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm bg-white">
                <option value="">Sin proyecto concreto</option>
                {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="tk-message" className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Mensaje</label>
            <textarea id="tk-message" value={message} onChange={e => setMessage(e.target.value)} rows={5} maxLength={4000} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm resize-y" placeholder="Cuéntanos qué necesitas con el detalle que puedas."/>
          </div>
          {err && <p className="text-sm text-red-600" role="alert">{err}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreating(false)} className="text-sm px-4 py-2 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50">Cancelar</button>
            <button type="button" onClick={create} disabled={busy || !subject.trim() || !message.trim()} className="inline-flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-xl text-white disabled:opacity-40" style={{ background: primary }}>
              {busy ? <Loader2 size={15} className="animate-spin"/> : <Send size={15}/>} Enviar
            </button>
          </div>
        </section>
      )}

      {tickets.length === 0 && !creating ? (
        <div className="bg-white rounded-2xl border border-gray-100 py-14 text-center text-gray-400 text-sm"><LifeBuoy size={22} className="mx-auto mb-2 text-gray-300" aria-hidden="true"/>No has abierto ningún ticket.</div>
      ) : tickets.map(t => {
        const st = TICKET[t.status]; const isOpen = open === t.id;
        return (
          <section key={t.id} className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
            <button type="button" onClick={() => setOpen(isOpen ? null : t.id)} aria-expanded={isOpen} className="w-full text-left px-5 py-4 flex items-center gap-3 hover:bg-gray-50">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-gray-900 truncate"><span className="font-mono text-gray-400 mr-2">#{t.number}</span>{t.subject}</span>
                <span className="block text-xs text-gray-400 mt-0.5">Último movimiento: {when(t.updated_at)} · {t.messages.length} {t.messages.length === 1 ? 'mensaje' : 'mensajes'}</span>
              </span>
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${st.cls}`}>{st.label}</span>
              {isOpen ? <ChevronUp size={16} className="text-gray-400 shrink-0"/> : <ChevronDown size={16} className="text-gray-400 shrink-0"/>}
            </button>
            {isOpen && (
              <div className="px-5 pb-5 border-t border-gray-50 pt-4 space-y-3">
                {t.messages.map(m => (
                  <div key={m.id} className={`flex ${m.from === 'client' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap break-words ${m.from === 'client' ? 'text-white' : 'bg-gray-100 text-gray-800'}`} style={m.from === 'client' ? { background: primary } : undefined}>
                      <p className={`text-[11px] font-semibold mb-0.5 ${m.from === 'client' ? 'text-white/80' : 'text-gray-500'}`}>{m.from === 'client' ? 'Tú' : 'Nuestro equipo'} · {when(m.at)}</p>
                      {m.text}
                    </div>
                  </div>
                ))}
                <div className="pt-2">
                  <label htmlFor={`tk-reply-${t.id}`} className="sr-only">Tu respuesta</label>
                  <textarea id={`tk-reply-${t.id}`} value={reply} onChange={e => setReply(e.target.value)} rows={3} maxLength={4000} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm resize-y" placeholder={t.status === 'closed' ? 'Si escribes, el ticket se vuelve a abrir.' : 'Escribe tu respuesta…'}/>
                  {err && <p className="text-sm text-red-600 mt-1" role="alert">{err}</p>}
                  <div className="flex justify-end mt-2">
                    <button type="button" onClick={() => send(t.id)} disabled={busy || !reply.trim()} className="inline-flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-xl text-white disabled:opacity-40" style={{ background: primary }}>
                      {busy ? <Loader2 size={15} className="animate-spin"/> : <Send size={15}/>} Enviar
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
