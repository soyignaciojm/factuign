import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/utils';
import { Check, Circle, AlertTriangle, Clock, Info, Snowflake, Ban, CircleCheck, GraduationCap, Briefcase, Loader2, PhoneOff } from 'lucide-react';

type Status = 'active' | 'frozen' | 'not_interested';
interface Pending { kind: string; text: string; date: string | null; days: number | null; severity: 'late' | 'soon' | 'info'; link: string; }
interface Enrollment { id: string; name: string; start: string | null; state: 'upcoming' | 'done'; steps: { label: string; done: boolean; detail: string }[]; closed: boolean; missing: string; }
interface Summary {
  no_contact: { since: string; last_attempt: string; days: number; attempts: number; channels: string[]; last_reply: string | null } | null;
  type: 'student' | 'project' | 'both' | 'contact'; status: Status; status_note: string; headline: string; blocked: boolean;
  no_interest: { about: string; reason: string; detail: string } | null;
  pending: Pending[]; pending_total: number; enrollments: Enrollment[];
  facts: { currency: string; invoiced: number; collected: number; outstanding: number; projects_open: number; projects_total: number; trainings_done: number; trainings_upcoming: number; reports: number; emails?: number; last_contact: { at: string; channel: string; text: string } | null; client_since: string | null };
}

const STATUS: Record<Status, { label: string; cls: string; Icon: typeof Check }> = {
  active:         { label: 'Activo',                 cls: 'bg-emerald-100 text-emerald-700', Icon: CircleCheck },
  frozen:         { label: 'Congelado',              cls: 'bg-sky-100 text-sky-700',         Icon: Snowflake },
  not_interested: { label: 'No quiere la formación', cls: 'bg-gray-200 text-gray-700',       Icon: Ban },
};
const TYPE: Record<Summary['type'], string> = { student: 'Alumno', project: 'Cliente de proyecto', both: 'Alumno y cliente de proyecto', contact: 'Contacto' };
const SEV = {
  late: { cls: 'text-red-600', Icon: AlertTriangle },
  soon: { cls: 'text-amber-600', Icon: Clock },
  info: { cls: 'text-gray-400', Icon: Info },
} as const;
const when = (d: number | null, date: string | null) => d === null || !date ? '' : d === 0 ? 'hoy' : d === 1 ? 'mañana' : d > 1 ? `${formatDate(date)} · en ${d} días` : d === -1 ? 'venció ayer' : `${formatDate(date)} · ${-d} días de retraso`;

/** Resumen del cliente: qué es, en qué estado está, qué falta por hacer con él y sus datos globales. */
export default function ClientSummary({ clientId }: { clientId: string }) {
  const qc = useQueryClient();
  const { data: s, isLoading } = useQuery<Summary>({
    queryKey: ['client-summary', clientId],
    queryFn: () => api.get(`/clients/${clientId}/summary`).then(r => r.data),
  });
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState<Status>('active');
  const [note, setNote] = useState('');
  const [all, setAll] = useState(false);
  const save = useMutation({
    mutationFn: () => api.put(`/clients/${clientId}/status`, { status, note }),
    onSuccess: () => { setEditing(false); qc.invalidateQueries({ queryKey: ['client-summary', clientId] }); },
  });

  if (isLoading) return <div className="card p-5 mb-5"><Loader2 className="animate-spin text-gray-300" size={18}/></div>;
  if (!s) return null;
  const st = STATUS[s.status];
  const shown = all ? s.pending : s.pending.slice(0, 5);
  const f = s.facts;

  return (
    <section className="card p-5 mb-5" aria-label="Resumen del cliente">
      {s.no_contact && (
        <div className="mb-4 rounded-2xl border border-red-200/80 bg-red-50/70 px-4 py-3.5 flex items-center gap-4 flex-wrap" role="alert">
          <span className="w-10 h-10 rounded-full bg-red-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-red-300"><PhoneOff size={18} aria-hidden="true"/></span>
          <div className="min-w-0 flex-1">
            <p className="font-bold text-red-700 tracking-wide text-sm">NO CONTACTO</p>
            <p className="text-sm text-red-900/80">
              {s.no_contact.attempts} {s.no_contact.attempts === 1 ? 'intento' : 'intentos'} por {s.no_contact.channels.join(' y ')}, el último el {formatDate(s.no_contact.last_attempt)}. {s.no_contact.last_reply ? `Su último mensaje fue el ${formatDate(s.no_contact.last_reply)}.` : 'Nunca ha contestado.'}
            </p>
            <p className="text-xs text-red-900/50 mt-0.5">Se quita solo en cuanto conteste. Si ya no hay que insistirle, márcalo como «Congelado» o «No quiere la formación».</p>
          </div>
          <div className="text-right shrink-0">
            <p className="text-3xl font-bold text-red-600 leading-none tabular-nums">{s.no_contact.days}</p>
            <p className="text-[11px] uppercase tracking-wide text-red-700/70 mt-1">días sin responder</p>
          </div>
        </div>
      )}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap mb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Resumen</span>
            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 inline-flex items-center gap-1">
              {s.type === 'project' ? <Briefcase size={12}/> : <GraduationCap size={12}/>} {TYPE[s.type]}
            </span>
            <span className={`text-xs font-medium px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${st.cls}`}><st.Icon size={12}/> {st.label}</span>
            {s.blocked && <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-red-100 text-red-700">Bloqueado en el chat</span>}
          </div>
          <p className="text-base font-semibold text-gray-900 leading-snug">{s.no_contact ? s.headline.replace(/^NO CONTACTO:[^]*?\)\.\s*/, '') : s.headline}</p>
          {s.no_interest && s.status !== 'not_interested' && (
            <p className="text-sm text-gray-500 mt-1">Dijo que no le interesa{s.no_interest.about ? ` «${s.no_interest.about}»` : ''}: {s.no_interest.detail}</p>
          )}
        </div>
        {!editing && (
          <button type="button" className="btn-ghost text-xs py-1.5 px-3 shrink-0"
            onClick={() => { setStatus(s.status); setNote(s.status_note ?? ''); setEditing(true); }}>
            Cambiar estado
          </button>
        )}
      </div>

      {editing && (
        <div className="mt-4 rounded-xl border border-gray-100 bg-gray-50 p-4 space-y-3">
          <fieldset>
            <legend className="label">Estado del cliente</legend>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(STATUS) as Status[]).map(k => (
                <button key={k} type="button" aria-pressed={status === k} onClick={() => setStatus(k)}
                  className={`text-sm px-3 py-1.5 rounded-full border ${status === k ? 'font-semibold text-white border-transparent' : 'border-gray-200 text-gray-600 bg-white hover:bg-gray-50'}`}
                  style={status === k ? { background: 'var(--primary)' } : undefined}>
                  {STATUS[k].label}
                </button>
              ))}
            </div>
          </fieldset>
          <div>
            <label className="label" htmlFor="cs-note">Motivo o nota (opcional)</label>
            <input id="cs-note" className="input" maxLength={300} value={note} onChange={e => setNote(e.target.value)}
              placeholder={status === 'frozen' ? 'Vuelve en marzo, está de baja…' : status === 'not_interested' ? 'Se le va de precio, no tiene tiempo…' : ''}/>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="btn-primary text-sm" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Guardando…' : 'Guardar'}</button>
            <button type="button" className="btn-ghost text-sm" onClick={() => setEditing(false)}>Cancelar</button>
            {save.isError && <span className="text-sm text-red-600">No se ha podido guardar.</span>}
          </div>
        </div>
      )}

      {/* Matrículas abiertas: en qué paso está cada una */}
      {s.enrollments.filter(e => e.state === 'upcoming').map(e => (
        <div key={e.id} className="mt-4 rounded-xl border border-gray-100 p-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <Link to={`/projects/${e.id}`} className="text-sm font-semibold text-gray-900 hover:underline">Matrícula de «{e.name}»</Link>
            <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${e.closed ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
              {e.closed ? 'Cerrada' : `Falta ${e.missing}`}
            </span>
          </div>
          <ol className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
            {e.steps.map((step, i) => (
              <li key={i} className="flex items-center gap-1.5 text-sm">
                {step.done ? <Check size={15} className="text-emerald-600" aria-label="hecho"/> : <Circle size={15} className="text-gray-300" aria-label="pendiente"/>}
                <span className={step.done ? 'text-gray-800' : 'text-gray-400'}>{step.label}</span>
                {step.detail && <span className="text-xs text-gray-400">({step.detail})</span>}
              </li>
            ))}
          </ol>
          {e.start && <p className="text-xs text-gray-400 mt-2">Empieza el {formatDate(e.start)}</p>}
        </div>
      ))}

      {/* Qué queda pendiente */}
      <div className="mt-4">
        <h3 className="text-sm font-semibold text-gray-900 mb-2">Pendiente {s.pending_total > 0 && <span className="text-gray-400 font-normal">({s.pending_total})</span>}</h3>
        {s.pending.length === 0 ? (
          <p className="text-sm text-gray-400">No hay nada pendiente con este cliente.</p>
        ) : (
          <ul className="divide-y divide-gray-50">
            {shown.map((p, i) => {
              const sv = SEV[p.severity];
              return (
                <li key={i}>
                  <Link to={p.link || '#'} className="flex items-start gap-2 py-2 hover:bg-gray-50 -mx-2 px-2 rounded-lg">
                    <sv.Icon size={15} className={`${sv.cls} mt-0.5 shrink-0`} aria-hidden="true"/>
                    <span className="text-sm text-gray-800 flex-1 min-w-0">{p.text}</span>
                    <span className={`text-xs shrink-0 ${p.severity === 'late' ? 'text-red-600 font-semibold' : 'text-gray-400'}`}>{when(p.days, p.date)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {s.pending.length > 5 && (
          <button type="button" className="text-xs font-medium mt-1" style={{ color: 'var(--primary)' }} onClick={() => setAll(a => !a)}>
            {all ? 'Ver menos' : `Ver los ${s.pending.length}`}
          </button>
        )}
      </div>

      {/* Datos globales */}
      <dl className="mt-4 pt-4 border-t border-gray-100 grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3">
        {([
          ['Facturado', formatCurrency(f.invoiced, f.currency)],
          ['Cobrado', formatCurrency(f.collected, f.currency)],
          ['Por cobrar', formatCurrency(f.outstanding, f.currency)],
          ['Proyectos', f.projects_total ? `${f.projects_open} ${f.projects_open === 1 ? 'abierto' : 'abiertos'} de ${f.projects_total}` : 'Ninguno'],
          ['Formaciones', f.trainings_done + f.trainings_upcoming ? `${f.trainings_done} hechas · ${f.trainings_upcoming} por empezar` : 'Ninguna'],
          ['Informes de reunión', String(f.reports)],
          ...(typeof f.emails === 'number' ? [['Correos', String(f.emails)] as [string, string]] : []),
          ['Último contacto', f.last_contact ? `${formatDate(f.last_contact.at)} · ${f.last_contact.channel}` : 'Sin conversación'],
          ['Cliente desde', f.client_since ? formatDate(f.client_since) : '—'],
        ] as [string, string][]).map(([label, value]) => (
          <div key={label}>
            <dt className="text-[11px] uppercase tracking-wide text-gray-400">{label}</dt>
            <dd className={`text-sm font-semibold mt-0.5 ${label === 'Por cobrar' && f.outstanding > 0 ? 'text-amber-700' : 'text-gray-900'}`}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
