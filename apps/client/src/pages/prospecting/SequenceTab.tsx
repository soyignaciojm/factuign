import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Loader2, Plus, Trash2, X, Mail, MessageCircle, Send, Pause, Play, AlertTriangle, CheckCircle2, Info, MousePointerClick, Reply, Ban, Clock, Zap, Hourglass, Flag, Hand, ArrowUp, ArrowDown, Link2, Eye, ChevronRight, Sparkles, Target, RotateCcw, BarChart3 } from 'lucide-react';

type When = 'siempre' | 'clic' | 'sin_clic';
interface Step { id?: string; channel: 'email' | 'whatsapp'; wait_days: number; when: When; subject: string; body: string; template: string; params: string[] }
interface Sequence { steps: Step[]; link: string; link_text: string; daily_limit: number; paused: boolean; product?: string; product_info?: string; audience?: { segment: string; label: string; lead_ids: string[] } }
interface Person { id: string; name: string; city: string; stage: string; state: 'activo' | 'terminado' | 'parado'; next_at: string | null; sent: number; last_sent_at: string | null; opened_approx: boolean; clicked_at: string | null; replied_at: string | null; replied_via: string | null; auto_reply_at: string | null; stopped_reason: string; error: string; skipped: string[] }
export interface SeqItem { id: string; name: string; steps: number; first_channel: 'email' | 'whatsapp' | null; paused: boolean; total: number; active: number; replied: number; clicked: number; emailed: number; emails: number; opened_approx: number; unsubscribed: number }
export interface PendingLead { id: string; name: string }
/** Abre el editor de una campaña desde cualquier punto de Prospección; con `lead`, recuerda a quién hay que enviársela. */
export const SeqNav = createContext<{ open: (seqId: string, lead?: PendingLead) => void }>({ open: () => undefined });
interface SeqData {
  id: string; name: string; sequence: Sequence; in_window: boolean; smtp: boolean;
  summary: { total: number; active: number; finished: number; stopped: number; emails: number; whatsapps: number; opened_approx: number; clicked: number; replied: number; unsubscribed: number; errors: number };
  templates: { name: string; params: number; text: string }[]; templates_error: string; people: Person[];
}
interface Preview {
  sequence_id: string; sequence_name: string; will: number; people: { id: string; name: string; to: string }[]; excluded: { name: string; reason: string }[];
  preview_for: string; preview: { n: number; channel: string; when: string; cond: string; subject: string; text: string }[]; daily_limit: number; paused: boolean; done: boolean; note: string;
}

const errText = (e: any) => String(e?.response?.data?.message ?? e?.message ?? 'No se ha podido hacer.');
const fmtWhen = (iso: string | null) => iso ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const STOP: Record<string, string> = { respuesta: 'Ha respondido', baja: 'Se dio de baja', cerrado: 'Negocio cerrado en la lista', manual: 'Parado a mano', error: 'Fallo de envío' };
/** Las ventanas se pintan sobre toda la aplicación: dentro de una tarjeta de cristal quedarían recortadas. */
const overlay = (node: React.ReactElement) => createPortal(node, document.querySelector('.app-shell') ?? document.body);
const newStep = (first: boolean): Step => ({ channel: 'email', wait_days: first ? 0 : 3, when: 'siempre', subject: '', body: '', template: '', params: [] });

/** Vista previa y confirmación antes de meter negocios en la secuencia. Nada sale sin pulsar el botón final. */
export function EnrollModal({ seqId, body, onClose }: { seqId: string; body: { ids?: string[]; stage?: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery<Preview>({
    queryKey: ['prospecting-enroll-preview', seqId, body], queryFn: () => api.post(`/prospecting/sequences/${seqId}/enroll`, body).then(r => r.data), retry: false, gcTime: 0,
  });
  const go = useMutation({
    mutationFn: () => api.post(`/prospecting/sequences/${seqId}/enroll`, { ...body, confirm: true }).then(r => r.data as Preview),
    onSuccess: () => { ['prospecting-sequence', 'prospecting-sequences', 'prospecting-leads', 'prospecting-route'].forEach(k => qc.invalidateQueries({ queryKey: [k] })); },
  });
  return overlay(
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-label="Antes de enviar">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-900">Antes de enviar{data ? <span className="font-normal text-gray-500"> · {data.sequence_name}</span> : null}</h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar"><X size={18}/></button>
        </div>
        <div className="p-6 space-y-4 text-sm">
          {isLoading && <Loader2 className="animate-spin text-gray-400 mx-auto"/>}
          {error && <p className="text-red-600">{errText(error)}</p>}
          {go.isSuccess && (
            <>
              <p className="text-emerald-700 flex gap-2"><CheckCircle2 size={16} className="flex-shrink-0 mt-0.5"/> {go.data.will} {go.data.will === 1 ? 'negocio ha entrado' : 'negocios han entrado'} en la campaña. {go.data.note}</p>
              <div className="flex justify-end"><button type="button" className="btn-primary" onClick={onClose}>Cerrar</button></div>
            </>
          )}
          {data && !go.isSuccess && (
            <>
              {data.will === 0
                ? <p className="text-gray-700">Ningún negocio puede entrar en esta campaña.</p>
                : <p className="text-gray-800">Van a recibir los mensajes <b>{data.will}</b> {data.will === 1 ? 'negocio' : 'negocios'} (como mucho {data.daily_limit} envíos al día):</p>}
              {data.will > 0 && <ul className="pl-4 list-disc text-gray-700 max-h-32 overflow-y-auto">{data.people.map(p => <li key={p.id}>{p.name}{p.to ? <span className="text-gray-400"> · {p.to}</span> : null}</li>)}</ul>}
              {data.excluded.length > 0 && (
                <details className="text-gray-600">
                  <summary className="cursor-pointer text-gray-500">Se quedan fuera: {data.excluded.length}</summary>
                  <ul className="mt-1 pl-4 list-disc">{data.excluded.map((e, i) => <li key={i}>{e.name}: {e.reason}</li>)}</ul>
                </details>
              )}
              {data.will > 0 && (
                <>
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Así le saldrían a {data.preview_for}</p>
                  <div className="space-y-3">
                    {data.preview.map(p => (
                      <div key={p.n} className="rounded-lg border border-gray-200 p-3">
                        <p className="text-xs text-gray-500">{p.n}. {p.channel === 'email' ? 'Correo' : 'WhatsApp'} · {p.when}{p.cond ? ` · ${p.cond}` : ''}</p>
                        {p.subject && <p className="font-medium text-gray-900 mt-1">{p.subject}</p>}
                        <p className="text-gray-700 whitespace-pre-wrap mt-1">{p.text}</p>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3 flex gap-2"><AlertTriangle size={14} className="flex-shrink-0 mt-0.5"/> El correo comercial a quien no lo ha pedido exige permiso previo. Lo seguro es enviarlo a negocios con los que ya has hablado. {data.note}</p>
                  {data.paused && <p className="text-xs text-amber-800">La campaña está en pausa: entrarán, pero no saldrá nada hasta que la reanudes.</p>}
                </>
              )}
              {go.isError && <p className="text-red-600">{errText(go.error)}</p>}
              <div className="flex justify-end gap-2">
                <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
                {data.will > 0 && <button type="button" className="btn-primary" disabled={go.isPending} onClick={() => go.mutate()}>{go.isPending ? <Loader2 size={15} className="animate-spin"/> : <Send size={15}/>} Enviar a {data.will} {data.will === 1 ? 'negocio' : 'negocios'}</button>}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Nombre para una campaña nueva. Crearla no envía nada: después se escribe en el editor. */
function NewSequenceForm({ onCreated, cta = 'Crear y escribirla' }: { onCreated: (id: string) => void; cta?: string }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const make = useMutation({
    mutationFn: () => api.post('/prospecting/sequences', { name }).then(r => r.data as { id: string }),
    onSuccess: r => { qc.invalidateQueries({ queryKey: ['prospecting-sequences'] }); onCreated(r.id); },
  });
  return (
    <form className="space-y-2" onSubmit={e => { e.preventDefault(); if (name.trim().length > 1) make.mutate(); }}>
      <label className="label" htmlFor="seq-new-name">Nombre de la campaña nueva</label>
      <div className="flex flex-wrap gap-2">
        <input id="seq-new-name" className="input flex-1 min-w-[200px]" maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="Clínicas dentales: agenda"/>
        <button type="submit" className="btn-primary" disabled={name.trim().length < 2 || make.isPending}>{make.isPending ? <Loader2 size={15} className="animate-spin"/> : <Plus size={15}/>} {cta}</button>
      </div>
      {make.isError && <p className="text-sm text-red-600">{errText(make.error)}</p>}
    </form>
  );
}

/** Desde la ficha de un negocio: elegir en qué campaña entra, o crear una nueva para él. */
export function ChooseSequence({ lead, onClose }: { lead: PendingLead; onClose: () => void }) {
  const nav = useContext(SeqNav);
  const { data, isLoading, error } = useQuery<SeqItem[]>({ queryKey: ['prospecting-sequences'], queryFn: () => api.get('/prospecting/sequences').then(r => r.data) });
  const [picked, setPicked] = useState('');
  if (picked) return <EnrollModal seqId={picked} body={{ ids: [lead.id] }} onClose={onClose}/>;
  const edit = (id: string) => { onClose(); nav.open(id, lead); };
  return overlay(
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-label="Elegir la campaña de correo">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-gray-100">
          <div><h2 className="font-semibold text-gray-900">¿Qué campaña le envías?</h2><p className="text-sm text-gray-500 mt-0.5">A {lead.name}. Todavía no se envía nada: antes verás los textos.</p></div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar"><X size={18}/></button>
        </div>
        <div className="p-6 space-y-4 text-sm">
          {isLoading && <Loader2 className="animate-spin text-gray-400 mx-auto"/>}
          {error && <p className="text-red-600">{errText(error)}</p>}
          {data && data.length > 0 && (
            <ul className="rounded-xl border border-gray-200 divide-y divide-gray-100">
              {data.map(q => (
                <li key={q.id}>
                  <button type="button" className="w-full flex items-center gap-3 px-3 py-3 text-left hover:bg-gray-50" onClick={() => q.steps ? setPicked(q.id) : edit(q.id)}>
                    <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 text-white" style={{ background: 'var(--primary)' }}>{q.first_channel === 'whatsapp' ? <MessageCircle size={16}/> : <Mail size={16}/>}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-gray-900 truncate">{q.name}</span>
                      <span className="block text-xs text-gray-500">{q.steps ? `${q.steps} ${q.steps === 1 ? 'mensaje' : 'mensajes'} · ${q.total} ${q.total === 1 ? 'negocio' : 'negocios'} hasta ahora${q.paused ? ' · en pausa' : ''}` : 'Sin escribir todavía: pulsa para escribirla'}</span>
                    </span>
                    <ChevronRight size={16} className="text-gray-400 shrink-0"/>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {data && data.length === 0 && <p className="text-gray-600">Todavía no tienes ninguna campaña de correo. Crea la primera aquí mismo.</p>}
          {data && (
            <div className="rounded-xl border border-dashed border-gray-300 p-4 space-y-2">
              <NewSequenceForm onCreated={edit}/>
              <p className="text-xs text-gray-500">La escribes tú en el editor y, al guardarla, tendrás el botón para enviársela a {lead.name}.</p>
              <p className="text-xs text-gray-500 flex gap-1.5"><Sparkles size={13} className="flex-shrink-0 mt-0.5"/> También puedes pedirle a Claude que la escriba por ti: cuando la guarde aparecerá en esta lista.</p>
            </div>
          )}
        </div>
      </div>
    </div>,
  );
}

const VARS: { key: string; label: string; sample: string }[] = [
  { key: 'negocio', label: 'Nombre del negocio', sample: 'Clínica Ejemplo' },
  { key: 'ciudad', label: 'Ciudad', sample: 'Valencia' },
  { key: 'tipo', label: 'Tipo de negocio', sample: 'clínica dental' },
  { key: 'frase', label: 'Frase a medida', sample: 'He visto que trabajáis con cita y tenéis muchas reseñas.' },
];
const fill = (t: string) => VARS.reduce((acc, v) => acc.replace(new RegExp(`\\{\\{\\s*${v.key}\\s*\\}\\}`, 'gi'), v.sample), t);
const COND: Record<When, string> = { siempre: '', sin_clic: 'solo si no pulsó el enlace', clic: 'solo si pulsó el enlace' };

const Line = () => <div className="w-px h-6 bg-gray-300" aria-hidden="true"/>;
function AddButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label}
      className="w-8 h-8 rounded-full border border-dashed border-gray-400 bg-white text-gray-500 flex items-center justify-center hover:border-[var(--primary)] hover:text-[var(--primary)] hover:scale-110 transition-transform">
      <Plus size={15}/>
    </button>
  );
}
function Panel({ title, hint, wide, onClose, children }: { title: string; hint?: string; wide?: boolean; onClose: () => void; children: React.ReactNode }) {
  return overlay(
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`bg-white rounded-2xl shadow-xl w-full ${wide ? 'max-w-5xl' : 'max-w-md'} max-h-[92vh] overflow-y-auto`}>
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-gray-100">
          <div><h2 className="font-semibold text-gray-900">{title}</h2>{hint && <p className="text-sm text-gray-500 mt-0.5">{hint}</p>}</div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar"><X size={18}/></button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

/** Ventana para escribir un correo, con las variables a un clic y cómo lo verá el negocio. */
function EmailEditor({ step, n, seq, onStep, onSeq, onClose }: { step: Step; n: number; seq: Sequence; onStep: (p: Partial<Step>) => void; onSeq: (p: Partial<Sequence>) => void; onClose: () => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  // Quien firma los correos: el de Configuración → Negocio y agente.
  const { data: biz } = useQuery<{ profile: { signer_name: string }; company?: string }>({ queryKey: ['business'], queryFn: () => api.get('/company/business').then(r => r.data), retry: false });
  const { data: tenant } = useQuery<{ name?: string }>({ queryKey: ['company'], queryFn: () => api.get('/company').then(r => r.data), retry: false });
  const signer = biz?.profile?.signer_name || tenant?.name || 'Tu nombre';
  const insert = (text: string) => {
    const el = area.current, at = el ? el.selectionStart : step.body.length, end = el ? el.selectionEnd : step.body.length;
    onStep({ body: step.body.slice(0, at) + text + step.body.slice(end) });
    requestAnimationFrame(() => { if (el) { el.focus(); el.selectionStart = el.selectionEnd = at + text.length; } });
  };
  const usesLink = /\{\{\s*enlace\s*\}\}/i.test(step.body);
  const parts = fill(step.body).split(/\n{2,}/);
  return (
    <Panel title={`Correo ${n}`} hint="Escríbelo como se lo escribirías tú. Los cambios se quedan en el editor hasta que pulses «Guardar la campaña»." wide onClose={onClose}>
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="space-y-3">
          <div><label className="label">Asunto</label><input className="input w-full" maxLength={150} value={step.subject} onChange={e => onStep({ subject: e.target.value })} placeholder="Una idea para {{negocio}}"/></div>
          <div>
            <label className="label">Texto</label>
            <textarea ref={area} className="input w-full" rows={12} maxLength={3000} value={step.body} onChange={e => onStep({ body: e.target.value })} placeholder={'Hola,\n\nHe visto {{negocio}} y…'}/>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {VARS.map(v => <button key={v.key} type="button" className="text-xs font-medium px-2.5 py-1 rounded-full bg-gray-100 text-gray-700 hover:bg-gray-200" onClick={() => insert(`{{${v.key}}}`)}>+ {v.label}</button>)}
              <button type="button" className="text-xs font-medium px-2.5 py-1 rounded-full inline-flex items-center gap-1" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }} onClick={() => insert('{{enlace}}')}><Link2 size={11}/> + Enlace</button>
            </div>
          </div>
          <div className="rounded-xl border border-gray-200 p-3 space-y-2">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide flex items-center gap-1.5"><Link2 size={13}/> El enlace (el mismo en toda la campaña)</p>
            <div className="grid sm:grid-cols-2 gap-2">
              <div><label className="label">Página a la que lleva</label><input className="input w-full" value={seq.link} onChange={e => onSeq({ link: e.target.value })} placeholder="https://…"/></div>
              <div><label className="label">Texto que se ve</label><input className="input w-full" maxLength={60} value={seq.link_text} onChange={e => onSeq({ link_text: e.target.value })}/></div>
            </div>
            {usesLink && !/^https:\/\/\S+$/i.test(seq.link) && <p className="text-xs text-amber-700">Has puesto el enlace en el texto: falta indicar a qué página lleva (tiene que empezar por https://).</p>}
            <p className="text-xs text-gray-500">Si un negocio lo pulsa, queda apuntado, te llega un aviso y puedes enviar un correo distinto a los que pulsaron y a los que no.</p>
          </div>
        </div>
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide flex items-center gap-1.5 mb-2"><Eye size={13}/> Así lo verá (con un negocio de ejemplo)</p>
          <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 bg-gray-50">
              <p className="text-xs text-gray-500">De: {signer}</p>
              <p className="font-semibold text-gray-900 mt-0.5 break-words">{fill(step.subject) || <span className="text-gray-400 font-normal">Sin asunto</span>}</p>
            </div>
            <div className="px-4 py-4 text-[15px] leading-relaxed text-gray-800 space-y-3 break-words">
              {step.body.trim() ? parts.map((p, i) => (
                <p key={i} className="whitespace-pre-line">{p.split(/(\{\{\s*enlace\s*\}\})/i).map((x, k) => /\{\{\s*enlace\s*\}\}/i.test(x)
                  ? <span key={k} className="font-semibold underline" style={{ color: 'var(--primary)' }}>{seq.link_text || 'Ver cómo funciona'}</span> : x)}</p>
              )) : <p className="text-gray-400">Aquí aparecerá tu texto.</p>}
              <div className="flex items-center gap-3 pt-2">
                <span className="w-11 h-11 rounded-full bg-gray-200 flex items-center justify-center text-xs text-gray-500">foto</span>
                <span className="text-sm font-semibold text-gray-900">{signer}</span>
              </div>
              <p className="text-xs text-gray-400 pt-2">Te escribo porque he visto la ficha pública de vuestro negocio en Google Maps. Si prefieres que no te escriba más, <span className="underline">dímelo aquí</span> y no vuelvo a hacerlo.</p>
            </div>
          </div>
          <p className="text-xs text-gray-500 mt-2">La firma con tu foto y la línea de baja se añaden solas.</p>
        </div>
      </div>
      <div className="flex justify-end mt-5"><button type="button" className="btn-primary" onClick={onClose}>Hecho</button></div>
    </Panel>
  );
}

interface PickLead { id: string; name: string; category: string; city: string; stage: string; score: number; emails: string[]; phone_kind: string; seq_state?: string | null; seq_id?: string | null; wa_consent_at?: string | null }
const STAGE_LABEL: Record<string, string> = { nuevo: 'Por visitar', volver: 'Volver otro día', interesado: 'Interesado', cita: 'Cita concertada', no_interesado: 'No le interesa', descartado: 'Descartado' };

/** Lista de todos los negocios guardados (de cualquier búsqueda) para marcar, uno a uno, a quién se le escribe. */
function PickLeads({ seqId, needsEmail, onPick }: { seqId: string; needsEmail: boolean; onPick: (ids: string[]) => void }) {
  const { data, isLoading, error } = useQuery<PickLead[]>({ queryKey: ['prospecting-leads', {}], queryFn: () => api.get('/prospecting/leads').then(r => r.data) });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const why = (l: PickLead) => l.seq_state === 'activo' ? (l.seq_id === seqId ? 'Ya está en esta campaña' : 'Ya está en otra campaña') : l.seq_state && (l.seq_id === seqId || !l.seq_id) ? 'Ya pasó por esta campaña'
    : ['cita', 'no_interesado', 'descartado'].includes(l.stage) ? STAGE_LABEL[l.stage]
    : needsEmail && !l.emails.length ? 'Sin correo' : !needsEmail && !l.wa_consent_at ? 'Sin permiso de WhatsApp' : '';
  const all = data ?? [];
  const ok = all.filter(l => !why(l));
  const shown = all.filter(l => !q.trim() || l.name.toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (id: string) => setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const mark = (ids: string[]) => setSel(new Set(ids));
  if (isLoading) return <Loader2 className="animate-spin text-gray-400 mx-auto"/>;
  if (error) return <p className="text-sm text-red-600">{errText(error)}</p>;
  if (!all.length) return <p className="text-sm text-gray-600">Todavía no hay negocios guardados. Lanza una búsqueda en «Búsquedas».</p>;
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input flex-1 min-w-[180px]" placeholder="Buscar por nombre" value={q} onChange={e => setQ(e.target.value)} aria-label="Buscar por nombre"/>
        <button type="button" className="btn-ghost text-xs" onClick={() => mark(ok.map(l => l.id))}>Marcar todos ({ok.length})</button>
        <button type="button" className="btn-ghost text-xs" onClick={() => mark(ok.filter(l => l.stage === 'interesado').map(l => l.id))}>Solo «Interesado» ({ok.filter(l => l.stage === 'interesado').length})</button>
        <button type="button" className="btn-ghost text-xs" onClick={() => mark([])}>Ninguno</button>
      </div>
      <ul className="max-h-[50vh] overflow-y-auto rounded-xl border border-gray-200 divide-y divide-gray-100">
        {shown.map(l => {
          const no = why(l);
          return (
            <li key={l.id}>
              <label className={`flex items-center gap-3 px-3 py-2.5 ${no ? 'opacity-50' : 'cursor-pointer hover:bg-gray-50'}`}>
                <input type="checkbox" disabled={!!no} checked={sel.has(l.id)} onChange={() => toggle(l.id)}/>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-gray-900 truncate">{l.name}</span>
                  <span className="block text-xs text-gray-500 truncate">{l.category} · {l.city}{l.emails[0] ? ` · ${l.emails[0]}` : ''}</span>
                </span>
                <span className="text-xs text-gray-500 shrink-0">{no || STAGE_LABEL[l.stage] || l.stage}</span>
                <span className="text-sm font-bold shrink-0 w-7 text-right" style={{ color: 'var(--primary)' }}>{l.score}</span>
              </label>
            </li>
          );
        })}
        {!shown.length && <li className="px-3 py-4 text-center text-gray-500">Ningún negocio con ese nombre.</li>}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-gray-500 flex gap-1.5"><Info size={13} className="flex-shrink-0 mt-0.5"/> Todavía no se envía nada: después verás los textos y tendrás que confirmar.</p>
        <button type="button" className="btn-primary" disabled={!sel.size} onClick={() => onPick([...sel])}><Send size={15}/> Seguir con {sel.size} {sel.size === 1 ? 'negocio' : 'negocios'}</button>
      </div>
    </div>
  );
}

const share = (n: number, of: number) => of > 0 ? ` · ${String(Math.round((n / of) * 1000) / 10).replace('.', ',')} %` : '';

/** Cómo van todas las campañas, de un vistazo. Pulsar una la abre debajo. */
function Overview({ all, cid, onOpen }: { all: SeqItem[]; cid: string; onOpen: (id: string) => void }) {
  const sent = all.filter(c => c.emailed > 0), idle = all.length - sent.length;
  if (!sent.length) return null;
  const sum = (k: 'emails' | 'emailed' | 'opened_approx' | 'clicked' | 'replied' | 'unsubscribed') => sent.reduce((n, c) => n + c[k], 0);
  const total = { emails: sum('emails'), emailed: sum('emailed'), opened_approx: sum('opened_approx'), clicked: sum('clicked'), replied: sum('replied'), unsubscribed: sum('unsubscribed') };
  const line = (c: typeof total) => <p className="text-xs font-normal text-gray-500 mt-0.5">Correos: {c.emails} · abiertos: {c.opened_approx} · pulsaron: {c.clicked} · respondieron: {c.replied}{c.unsubscribed > 0 ? ` · bajas: ${c.unsubscribed}` : ''}</p>;
  const cells = (c: Pick<SeqItem, 'emails' | 'emailed' | 'opened_approx' | 'clicked' | 'replied' | 'unsubscribed'>) => (<>
    <td className="py-2 px-2 text-right">{c.emailed}</td>
    <td className="py-2 px-2 text-right">{c.emails}</td>
    {[c.opened_approx, c.clicked, c.replied].map((n, i) => <td key={i} className="py-2 px-2 text-right whitespace-nowrap">{n}<span className="text-xs font-normal text-gray-400">{share(n, c.emailed)}</span></td>)}
    <td className="py-2 pl-2 text-right">{c.unsubscribed}</td>
  </>);
  return (
    <div className="card p-5">
      <h3 className="font-semibold text-gray-900 flex items-center gap-2"><BarChart3 size={16} className="text-gray-400"/> Todas las campañas</h3>
      <ul className="sm:hidden mt-3 text-sm text-gray-700">
        {sent.map(c => (
          <li key={c.id} className="border-t border-gray-100 py-2">
            <button type="button" onClick={() => onOpen(c.id)} aria-current={c.id === cid ? 'true' : undefined} className={`text-left ${c.id === cid ? 'font-semibold text-gray-900' : ''}`}>{c.name}</button>{c.paused && <span className="badge-draft ml-2">En pausa</span>}
            {line(c)}
          </li>
        ))}
        {sent.length > 1 && <li className="border-t border-gray-300 py-2 font-semibold text-gray-900">Total{line(total)}</li>}
      </ul>
      <div className="hidden sm:block overflow-x-auto mt-3">
        <table className="w-full text-sm text-gray-700">
          <thead><tr className="text-right text-xs text-gray-400 uppercase tracking-wide"><th className="pb-2 pr-2 text-left">Campaña</th><th className="pb-2 px-2">Negocios</th><th className="pb-2 px-2">Correos</th><th className="pb-2 px-2">Abiertos</th><th className="pb-2 px-2">Pulsaron</th><th className="pb-2 px-2">Respondieron</th><th className="pb-2 pl-2">Bajas</th></tr></thead>
          <tbody>
            {sent.map(c => (
              <tr key={c.id} className="border-t border-gray-100">
                <td className="py-2 pr-2 min-w-[180px]"><button type="button" onClick={() => onOpen(c.id)} aria-current={c.id === cid ? 'true' : undefined} className={`text-left hover:underline ${c.id === cid ? 'font-semibold text-gray-900' : ''}`}>{c.name}</button>{c.paused && <span className="badge-draft ml-2">En pausa</span>}</td>
                {cells(c)}
              </tr>
            ))}
          </tbody>
          {sent.length > 1 && <tfoot><tr className="border-t border-gray-300 font-semibold text-gray-900"><td className="py-2 pr-2">Total</td>{cells(total)}</tr></tfoot>}
        </table>
      </div>
      <p className="text-xs text-gray-500 mt-3">Los porcentajes son sobre los negocios que ya han recibido algún correo. Las aperturas son orientativas: algunos programas de correo abren los mensajes solos y otros no avisan. Las respuestas automáticas no cuentan.{idle > 0 ? ` ${idle === 1 ? 'Hay 1 campaña' : `Hay ${idle} campañas`} sin envíos todavía.` : ''}</p>
    </div>
  );
}

export default function SequenceTab({ ready, seqId, setSeqId, pending, clearPending }: { ready: boolean; seqId: string; setSeqId: (v: string) => void; pending: PendingLead | null; clearPending: () => void }) {
  const qc = useQueryClient();
  const list = useQuery<SeqItem[]>({ queryKey: ['prospecting-sequences'], queryFn: () => api.get('/prospecting/sequences').then(r => r.data), enabled: ready });
  const all = list.data ?? [];
  const cid = (seqId && all.some(q => q.id === seqId) ? seqId : '') || all[0]?.id || '';
  const { data, isLoading, error } = useQuery<SeqData>({
    queryKey: ['prospecting-sequence', cid], queryFn: () => api.get(`/prospecting/sequences/${cid}`).then(r => r.data), enabled: ready && !!cid, refetchInterval: 60_000,
  });
  // Lo que el negocio ofrece (Configuración → Agente IA): para rellenar «Qué se ofrece» con un clic. Solo lo recibe el administrador.
  const offered = useQuery<{ products: { id: string; name: string; active: boolean; what: string; extras: string }[] }>({ queryKey: ['agent-products'], queryFn: () => api.get('/agent-rules/products').then(r => r.data), retry: false, enabled: ready });
  const [seq, setSeq] = useState<Sequence | null>(null);
  const [name, setName] = useState('');
  const [dirty, setDirty] = useState(false);
  const [enroll, setEnroll] = useState<{ ids?: string[]; stage?: string } | null>(null);
  type PanelState = { kind: 'trigger' } | { kind: 'add'; at: number } | { kind: 'message'; i: number } | { kind: 'wait'; i: number } | { kind: 'goal' } | { kind: 'new' } | { kind: 'delete' } | null;
  const [panel, setPanel] = useState<PanelState>(null);
  useEffect(() => { setSeq(null); setDirty(false); setPanel(null); }, [cid]);
  useEffect(() => { if (data && !dirty) { setSeq(data.sequence); setName(data.name); } }, [data, dirty]);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['prospecting-sequence'] }); qc.invalidateQueries({ queryKey: ['prospecting-sequences'] }); };
  const save = useMutation({ mutationFn: () => api.put(`/prospecting/sequences/${cid}`, { ...seq, name }).then(r => r.data), onSuccess: () => { setDirty(false); refresh(); } });
  const pause = useMutation({ mutationFn: (paused: boolean) => api.post(`/prospecting/sequences/${cid}/pause`, { paused }).then(r => r.data), onSuccess: refresh });
  const stop = useMutation({ mutationFn: (id: string) => api.post(`/prospecting/leads/${id}/sequence/stop`).then(r => r.data), onSuccess: refresh });
  const resume = useMutation({ mutationFn: (id: string) => api.post(`/prospecting/leads/${id}/sequence/resume`).then(r => r.data), onSuccess: refresh, onError: e => window.alert(errText(e)) });
  const del = useMutation({ mutationFn: () => api.delete(`/prospecting/sequences/${cid}`).then(r => r.data), onSuccess: () => { setPanel(null); setSeqId(''); clearPending(); refresh(); qc.invalidateQueries({ queryKey: ['prospecting-leads'] }); } });

  if (!ready) return <div className="card p-5 text-sm text-amber-800 bg-amber-50 border border-amber-200 flex gap-2"><AlertTriangle size={16} className="flex-shrink-0 mt-0.5"/> Falta actualizar la base de datos para las campañas de correo (migración 043). Hasta entonces no se puede enviar nada.</div>;
  if (list.isLoading) return <div className="card p-8 text-center text-gray-400"><Loader2 className="animate-spin mx-auto"/></div>;
  if (list.error) return <div className="card p-5 text-sm text-red-600">{errText(list.error)}</div>;
  if (!all.length) return (
    <div className="card p-6 max-w-xl mx-auto space-y-3">
      <h3 className="font-semibold text-gray-900">Tu primera campaña de correo</h3>
      <p className="text-sm text-gray-600">Una campaña son los correos que quieres enviar y cada cuántos días. La escribes una vez y la usas con los negocios que elijas, de cualquier búsqueda.</p>
      <NewSequenceForm onCreated={setSeqId}/>
      <p className="text-xs text-gray-500 flex gap-1.5"><Sparkles size={13} className="flex-shrink-0 mt-0.5"/> También puedes pedirle a Claude que la escriba: cuando la guarde aparecerá aquí.</p>
    </div>
  );

  const edit = (patch: Partial<Sequence>) => { setSeq(s => s ? { ...s, ...patch } : s); setDirty(true); };
  const steps = seq?.steps ?? [];
  const editStep = (i: number, patch: Partial<Step>) => edit({ steps: steps.map((s, j) => j === i ? { ...s, ...patch } : s) });
  const hasLinkBefore = (i: number) => steps.slice(0, i).some(s => s.channel === 'email' && /\{\{\s*enlace\s*\}\}/i.test(s.body));
  /** Tras mover, quitar o añadir: el primero sale al entrar y sin condición; los demás esperan al menos un día. */
  const tidy = (list: Step[]) => list.map((s, i) => i === 0 ? { ...s, wait_days: 0, when: 'siempre' as When } : { ...s, wait_days: Math.max(1, s.wait_days || 3) });
  const addAt = (at: number, channel: Step['channel']) => { const list = [...steps]; list.splice(at, 0, { ...newStep(at === 0), channel }); edit({ steps: tidy(list) }); setPanel({ kind: 'message', i: at }); };
  const move = (i: number, d: number) => { const list = [...steps]; const [x] = list.splice(i, 1); list.splice(i + d, 0, x); edit({ steps: tidy(list) }); };
  const s = data?.summary;
  const cur = panel?.kind === 'message' || panel?.kind === 'wait' ? steps[panel.i] : undefined;

  const change = (id: string) => { if (id !== cid && (!dirty || window.confirm('Hay cambios sin guardar en esta campaña. ¿Cambiar de campaña y perderlos?'))) { clearPending(); setSeqId(id); } };

  return (
    <div className="space-y-4">
      <Overview all={all} cid={cid} onOpen={change}/>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm text-gray-500">Campaña
          <select className="input w-auto max-w-[260px]" value={cid} onChange={e => change(e.target.value)} aria-label="Campaña de correo">
            {all.map(c => <option key={c.id} value={c.id}>{c.name}{c.steps ? '' : ' (sin escribir)'}</option>)}
          </select>
        </label>
        <button type="button" className="btn-outline" onClick={() => setPanel({ kind: 'new' })}><Plus size={15}/> Nueva campaña</button>
        {data && data.sequence.steps.length > 0 && (
          <button type="button" className="btn-outline" disabled={pause.isPending} onClick={() => pause.mutate(!data.sequence.paused)}>
            {data.sequence.paused ? <><Play size={15}/> Reanudar los envíos</> : <><Pause size={15}/> Pausar los envíos</>}
          </button>
        )}
        {data?.sequence.paused && <span className="badge-pending">En pausa: no sale nada</span>}
        <span className="ml-auto flex items-center gap-3">
          {save.isSuccess && !dirty && <span className="text-sm text-emerald-700"><CheckCircle2 size={14} className="inline -mt-0.5"/> Guardada</span>}
          {dirty && <span className="text-xs text-amber-700">Hay cambios sin guardar</span>}
          {seq && <button type="button" className="btn-primary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{save.isPending ? <Loader2 size={15} className="animate-spin"/> : null} Guardar la campaña</button>}
        </span>
      </div>
      {save.isError && <div className="card p-4 text-sm text-red-600 flex gap-2"><AlertTriangle size={16} className="flex-shrink-0 mt-0.5"/> {errText(save.error)}</div>}
      {isLoading && <div className="card p-8 text-center text-gray-400"><Loader2 className="animate-spin mx-auto"/></div>}
      {error && <div className="card p-5 text-sm text-red-600">{errText(error)}</div>}

      {panel?.kind === 'new' && (
        <Panel title="Nueva campaña de correo" hint="Crearla no envía nada: después la escribes aquí" onClose={() => setPanel(null)}>
          <NewSequenceForm onCreated={id => { setPanel(null); clearPending(); setSeqId(id); }}/>
        </Panel>
      )}
      {panel?.kind === 'delete' && data && (
        <Panel title="Borrar la campaña" onClose={() => setPanel(null)}>
          <div className="space-y-3 text-sm text-gray-700">
            <p>Se borra «{data.name}» con sus mensajes.{data.summary.active > 0 ? ` ${data.summary.active} ${data.summary.active === 1 ? 'negocio la tiene' : 'negocios la tienen'} en marcha: dejarán de recibir mensajes.` : ''} Lo ya enviado queda apuntado en la ficha de cada negocio.</p>
            {del.isError && <p className="text-red-600">{errText(del.error)}</p>}
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setPanel(null)}>Cancelar</button><button type="button" className="btn-primary" disabled={del.isPending} onClick={() => del.mutate()}>{del.isPending ? <Loader2 size={15} className="animate-spin"/> : <Trash2 size={15}/>} Borrar la campaña</button></div>
          </div>
        </Panel>
      )}

      {data && seq && (
        <>
          {!pending && !!data.sequence.audience?.lead_ids.length && !data.people.length && (
            <div className="card p-4 flex flex-wrap items-center gap-3 border border-sky-200 bg-sky-50">
              <Send size={16} className="text-sky-700 shrink-0"/>
              <p className="text-sm text-sky-900 flex-1 min-w-[200px]">El asistente preparó esta campaña para <b>{data.sequence.audience.lead_ids.length} negocio{data.sequence.audience.lead_ids.length === 1 ? '' : 's'}</b>{data.sequence.audience.label ? ` (${data.sequence.audience.label})` : ''}. Todavía no hay nadie dentro y no se ha enviado nada.</p>
              <button type="button" className="btn-primary" disabled={dirty || !data.sequence.steps.length} onClick={() => setEnroll({ ids: data.sequence.audience!.lead_ids })}><Send size={15}/> Ver a quién le iría</button>
            </div>
          )}
          {pending && (
            <div className="card p-4 flex flex-wrap items-center gap-3 border border-sky-200 bg-sky-50">
              <Send size={16} className="text-sky-700 shrink-0"/>
              <p className="text-sm text-sky-900 flex-1 min-w-[200px]">Esta campaña es para <b>{pending.name}</b>. {steps.length === 0 ? 'Escribe el primer correo con el botón +.' : dirty || !data.sequence.steps.length ? 'Guárdala y podrás enviársela.' : 'Ya está guardada: puedes enviársela.'}</p>
              <button type="button" className="btn-primary" disabled={dirty || !data.sequence.steps.length} onClick={() => setEnroll({ ids: [pending.id] })}><Send size={15}/> Enviar a {pending.name}</button>
              <button type="button" className="btn-ghost text-xs" onClick={clearPending}>Ahora no</button>
            </div>
          )}
          {!data.smtp && <div className="card p-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 flex gap-2"><AlertTriangle size={16} className="flex-shrink-0 mt-0.5"/> El correo saliente no está configurado (Configuración → Integraciones).</div>}

          {s && s.total > 0 && (
            <div className="card p-5">
              <h3 className="font-semibold text-gray-900">Cómo va</h3>
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                <div><p className="text-2xl font-bold text-gray-900">{s.total}</p><p className="text-gray-500">negocios ({s.active} en marcha)</p></div>
                <div><p className="text-2xl font-bold text-gray-900">{s.emails + s.whatsapps}</p><p className="text-gray-500">mensajes enviados</p></div>
                <div><p className="text-2xl font-bold text-gray-900">{s.clicked}</p><p className="text-gray-500">pulsaron el enlace</p></div>
                <div><p className="text-2xl font-bold" style={{ color: 'var(--primary)' }}>{s.replied}</p><p className="text-gray-500">respondieron</p></div>
              </div>
              <p className="text-xs text-gray-500 mt-3">Bajas: {s.unsubscribed} · fallos de envío: {s.errors} · aperturas: {s.opened_approx} (dato orientativo: muchos programas de correo abren los mensajes sin que nadie los lea).</p>
              {!data.in_window && s.active > 0 && <p className="text-xs text-gray-500 mt-1 flex gap-1.5"><Clock size={13} className="flex-shrink-0 mt-0.5"/> Ahora no se envía: los mensajes salen de lunes a viernes de 9 a 19 h.</p>}
            </div>
          )}

          <section className="card p-6" aria-label="Flujo de la campaña">
            <div className="flex flex-wrap items-end gap-2 max-w-md mx-auto mb-5">
              <div className="flex-1 min-w-[200px]"><label className="label" htmlFor="seq-name">Nombre de la campaña</label><input id="seq-name" className="input w-full" maxLength={80} value={name} onChange={e => { setName(e.target.value); setDirty(true); }}/></div>
              <button type="button" className="btn-ghost p-2 hover:text-red-600" aria-label="Borrar esta campaña" title="Borrar esta campaña" onClick={() => setPanel({ kind: 'delete' })}><Trash2 size={16}/></button>
            </div>
            <div className="max-w-md mx-auto mb-5 rounded-2xl border border-gray-200 bg-white p-4 space-y-3">
              <p className="text-xs font-bold uppercase tracking-wide flex items-center gap-1.5" style={{ color: 'var(--primary)' }}><Target size={14}/> Qué se ofrece en esta campaña</p>
              {!!offered.data?.products?.filter(p => p.active).length && (
                <div><label className="label" htmlFor="seq-product-pick">Elegir de lo que ofreces</label>
                  <select id="seq-product-pick" className="input w-full" value="" onChange={e => { const p = offered.data!.products.find(x => x.id === e.target.value); if (p) edit({ product: p.name, product_info: [p.what, p.extras ? `Se puede ampliar con: ${p.extras}` : ''].filter(Boolean).join('\n') }); }}>
                    <option value="">Elige uno para rellenar lo de abajo…</option>
                    {offered.data.products.filter(p => p.active).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select></div>
              )}
              <div><label className="label" htmlFor="seq-product">Producto o servicio (solo uno)</label><input id="seq-product" className="input w-full" maxLength={80} value={seq.product ?? ''} onChange={e => edit({ product: e.target.value })} placeholder="Agenda en línea"/></div>
              <div><label className="label" htmlFor="seq-product-info">Qué es y qué resuelve</label><textarea id="seq-product-info" className="input w-full" rows={3} maxLength={1500} value={seq.product_info ?? ''} onChange={e => edit({ product_info: e.target.value })} placeholder="En pocas líneas: qué es, para quién y qué problema quita."/></div>
              {(seq.product ?? '').trim()
                ? <p className="text-xs text-gray-500">Cuando un negocio de esta campaña escriba por WhatsApp, el agente le hablará solo de esto y no le ofrecerá nada más.</p>
                : <p className="text-xs text-amber-700 flex items-start gap-1.5"><AlertTriangle size={14} className="shrink-0 mt-0.5"/> Sin producto indicado, el agente no sabe a qué ceñirse y puede ofrecer otras cosas.</p>}
            </div>
            <div className="flex flex-col items-center">
              <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-4">
                <p className="text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 mb-3" style={{ color: 'var(--primary)' }}><Zap size={14}/> Cuando suceda esto</p>
                <button type="button" className="w-full flex items-center gap-3 rounded-xl border border-gray-100 px-3 py-2.5 text-left hover:bg-gray-50" onClick={() => setPanel({ kind: 'trigger' })}>
                  <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-sky-100 text-sky-700"><Hand size={16}/></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-gray-900">Lo metes tú a mano</span>
                    <span className="block text-xs text-gray-500">Elige aquí los negocios, o pulsa «Meter en una campaña» en la ficha de cualquier negocio</span>
                  </span>
                  <span className="btn-outline text-xs shrink-0">Elegir negocios</span>
                </button>
              </div>

              {steps.map((st, i) => (
                <div key={i} className="flex flex-col items-center w-full">
                  <Line/>
                  <AddButton label={`Añadir un mensaje antes del ${i + 1}`} onClick={() => setPanel({ kind: 'add', at: i })}/>
                  <Line/>
                  {i > 0 && (<>
                    <button type="button" onClick={() => setPanel({ kind: 'wait', i })}
                      className="inline-flex items-center gap-2 rounded-full border border-rose-200 bg-rose-50 text-rose-800 text-sm font-medium px-4 py-1.5 hover:bg-rose-100">
                      <Hourglass size={14}/> Esperar {st.wait_days} {st.wait_days === 1 ? 'día' : 'días'}{COND[st.when] ? ` · ${COND[st.when]}` : ''}
                    </button>
                    <Line/>
                  </>)}
                  <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-4">
                    <div className="flex items-start gap-3">
                      <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 text-white" style={{ background: 'var(--primary)' }}>{st.channel === 'email' ? <Mail size={16}/> : <MessageCircle size={16}/>}</span>
                      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setPanel({ kind: 'message', i })}>
                        <span className="block text-sm font-semibold text-gray-900">Enviar {st.channel === 'email' ? 'correo' : 'WhatsApp'} <span className="font-normal text-gray-400">· {i + 1}</span></span>
                        {st.channel === 'email'
                          ? (st.subject || st.body
                            ? <><span className="block text-sm text-gray-800 truncate">{st.subject || 'Sin asunto'}</span><span className="block text-sm text-gray-500 line-clamp-2 whitespace-pre-line">{st.body}</span></>
                            : <span className="block text-sm text-amber-700">Sin texto todavía: pulsa para escribirlo</span>)
                          : <span className="block text-sm text-gray-600">{st.template ? `Plantilla «${st.template}» · solo a quien dio permiso` : <span className="text-amber-700">Sin plantilla: pulsa para elegirla</span>}</span>}
                      </button>
                      <span className="flex items-center shrink-0">
                        <button type="button" className="btn-ghost p-1.5" disabled={i === 0} aria-label="Subir este mensaje" onClick={() => move(i, -1)}><ArrowUp size={14}/></button>
                        <button type="button" className="btn-ghost p-1.5" disabled={i === steps.length - 1} aria-label="Bajar este mensaje" onClick={() => move(i, 1)}><ArrowDown size={14}/></button>
                        <button type="button" className="btn-ghost p-1.5 hover:text-red-600" aria-label="Quitar este mensaje" onClick={() => edit({ steps: tidy(steps.filter((_, n) => n !== i)) })}><Trash2 size={14}/></button>
                      </span>
                    </div>
                  </div>
                </div>
              ))}
              {steps.length < 6 && (<>
                <Line/>
                <AddButton label="Añadir un mensaje al final" onClick={() => setPanel({ kind: 'add', at: steps.length })}/>
                {steps.length === 0 && <p className="text-sm text-gray-500 mt-2">Pulsa + para escribir el primer correo.</p>}
              </>)}
              {steps.length > 0 && (<>
                <Line/>
                <button type="button" onClick={() => setPanel({ kind: 'goal' })} className="w-full max-w-md rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-left flex items-start gap-3 hover:bg-emerald-100">
                  <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-emerald-600 text-white"><Flag size={16}/></span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-emerald-900">Cuándo sale de la campaña</span>
                    <span className="block text-sm text-emerald-800">Al responder, al darse de baja o al terminar los mensajes · {seq.daily_limit} envíos al día como mucho</span>
                  </span>
                </button>
              </>)}
            </div>
          </section>

          {data.people.length > 0 && (
            <div className="card p-5 overflow-x-auto">
              <h3 className="font-semibold text-gray-900 mb-3">Negocio a negocio</h3>
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-gray-400 uppercase tracking-wide"><th className="pb-2 pr-3">Negocio</th><th className="pb-2 pr-3">Estado</th><th className="pb-2 pr-3">Enviados</th><th className="pb-2 pr-3">Qué ha hecho</th><th className="pb-2"></th></tr></thead>
                <tbody>
                  {data.people.map(p => (
                    <tr key={p.id} className="border-t border-gray-100 align-top">
                      <td className="py-2 pr-3 font-medium text-gray-900">{p.name}<span className="block text-xs font-normal text-gray-400">{p.city}</span></td>
                      <td className="py-2 pr-3">
                        {p.state === 'activo' ? <span className="badge-pending">En marcha</span> : p.state === 'terminado' ? <span className="badge-draft">Terminada</span> : <span className={p.stopped_reason === 'respuesta' ? 'badge-paid' : 'badge-cancelled'}>{STOP[p.stopped_reason] ?? 'Parada'}</span>}
                        {p.next_at && <span className="block text-xs text-gray-400 mt-1">Siguiente: {fmtWhen(p.next_at)}</span>}
                        {p.error && <span className="block text-xs text-red-600 mt-1">{p.error}</span>}
                      </td>
                      <td className="py-2 pr-3 text-gray-700">{p.sent}{p.last_sent_at ? <span className="block text-xs text-gray-400">{fmtWhen(p.last_sent_at)}</span> : null}{p.skipped.length ? <span className="block text-xs text-gray-400" title={p.skipped.join(' · ')}>{p.skipped.length} saltado{p.skipped.length === 1 ? '' : 's'}</span> : null}</td>
                      <td className="py-2 pr-3 text-gray-700 space-y-0.5">
                        {p.replied_at && <p style={{ color: 'var(--primary)' }} className="font-medium"><Reply size={13} className="inline -mt-0.5"/> Respondió por {p.replied_via === 'whatsapp' ? 'WhatsApp' : 'correo'} · {fmtWhen(p.replied_at)}</p>}
                        {p.clicked_at && <p><MousePointerClick size={13} className="inline -mt-0.5 text-gray-400"/> Pulsó el enlace · {fmtWhen(p.clicked_at)}</p>}
                        {p.auto_reply_at && !p.replied_at && <p className="text-gray-500">Respuesta automática · {fmtWhen(p.auto_reply_at)}</p>}
                        {!p.replied_at && !p.clicked_at && <p className="text-gray-400">{p.opened_approx ? 'Puede que lo haya abierto' : 'Nada todavía'}</p>}
                      </td>
                      <td className="py-2 text-right">{p.state === 'activo' && <button type="button" className="btn-ghost text-xs" disabled={stop.isPending} onClick={() => stop.mutate(p.id)}><Ban size={13}/> Parar</button>}{p.state === 'parado' && p.stopped_reason === 'respuesta' && p.replied_via === 'email' && <button type="button" className="btn-ghost text-xs" disabled={resume.isPending} title="Era un mensaje automático: seguirá recibiendo los correos que faltan" onClick={() => { if (window.confirm(`¿Seguir con la campaña para ${p.name}? Recibirá los correos que le faltan.`)) resume.mutate(p.id); }}><RotateCcw size={13}/> No era una respuesta</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {panel?.kind === 'trigger' && (
            <Panel title="Elegir los negocios" hint="De todas tus búsquedas. Solo reciben los mensajes los que marques aquí" wide onClose={() => setPanel(null)}>
              {steps.length === 0 ? <p className="text-sm text-amber-700">Primero escribe al menos un mensaje.</p>
                : dirty || !data.sequence.steps.length ? <p className="text-sm text-amber-700">Guarda antes la campaña.</p>
                : <PickLeads seqId={cid} needsEmail={data.sequence.steps[0].channel === 'email'} onPick={ids => { setPanel(null); setEnroll({ ids }); }}/>}
            </Panel>
          )}
          {panel?.kind === 'add' && (
            <Panel title="Añadir un mensaje" hint="Elige por dónde se envía" onClose={() => setPanel(null)}>
              <div className="space-y-1">
                <button type="button" className="w-full text-left flex items-start gap-3 rounded-xl px-3 py-3 hover:bg-gray-50" onClick={() => addAt(panel.at, 'email')}>
                  <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-violet-100 text-violet-700"><Mail size={18}/></span>
                  <span><span className="block font-semibold text-gray-900">Correo</span><span className="block text-sm text-gray-500">Lo escribes tú, con asunto y texto</span></span>
                </button>
                <button type="button" className="w-full text-left flex items-start gap-3 rounded-xl px-3 py-3 hover:bg-gray-50" onClick={() => addAt(panel.at, 'whatsapp')}>
                  <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-emerald-100 text-emerald-700"><MessageCircle size={18}/></span>
                  <span><span className="block font-semibold text-gray-900">WhatsApp</span><span className="block text-sm text-gray-500">Una plantilla aprobada; solo a quien te dio permiso</span></span>
                </button>
              </div>
            </Panel>
          )}
          {panel?.kind === 'message' && cur?.channel === 'email' && (
            <EmailEditor step={cur} n={panel.i + 1} seq={seq} onStep={p => editStep(panel.i, p)} onSeq={edit} onClose={() => setPanel(null)}/>
          )}
          {panel?.kind === 'message' && cur?.channel === 'whatsapp' && (() => {
            const tpl = data.templates.find(t => t.name === cur.template);
            return (
              <Panel title={`WhatsApp ${panel.i + 1}`} hint="Fuera de una conversación abierta, WhatsApp solo deja enviar plantillas aprobadas" onClose={() => setPanel(null)}>
                <div className="space-y-3">
                  <div><label className="label">Plantilla aprobada</label>
                    <select className="input w-full" value={cur.template} onChange={e => { const t = data.templates.find(x => x.name === e.target.value); editStep(panel.i, { template: e.target.value, params: Array(t?.params ?? 0).fill('') }); }}>
                      <option value="">Elige una plantilla</option>
                      {data.templates.map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
                    </select>
                    {data.templates_error && <p className="text-xs text-amber-700 mt-1">{data.templates_error}</p>}
                  </div>
                  {tpl && <p className="text-sm text-gray-600 whitespace-pre-wrap rounded-lg bg-gray-50 p-3">{tpl.text}</p>}
                  {cur.params.map((p, k) => (
                    <div key={k}><label className="label">Variable {k + 1}</label><input className="input w-full" value={p} onChange={e => editStep(panel.i, { params: cur.params.map((x, y) => y === k ? e.target.value : x) })} placeholder="{{negocio}}"/></div>
                  ))}
                  <p className="text-xs text-gray-500 flex gap-1.5"><Info size={13} className="flex-shrink-0 mt-0.5"/> Solo sale a los negocios que tengan apuntado que dieron permiso para WhatsApp. A los demás se les salta este mensaje.</p>
                  <div className="flex justify-end"><button type="button" className="btn-primary" onClick={() => setPanel(null)}>Hecho</button></div>
                </div>
              </Panel>
            );
          })()}
          {panel?.kind === 'wait' && cur && (
            <Panel title="Espera y condición" hint={`Antes del mensaje ${panel.i + 1}`} onClose={() => setPanel(null)}>
              <div className="space-y-3">
                <div><label className="label">Días desde el mensaje anterior</label><input className="input w-28" type="number" min={1} max={60} value={cur.wait_days} onChange={e => editStep(panel.i, { wait_days: Math.max(1, Math.min(60, Number(e.target.value) || 1)) })}/></div>
                <div><label className="label">Se envía</label>
                  <select className="input w-full" value={cur.when} onChange={e => editStep(panel.i, { when: e.target.value as When })}>
                    <option value="siempre">Siempre</option>
                    <option value="sin_clic" disabled={!hasLinkBefore(panel.i)}>Solo si NO pulsó el enlace</option>
                    <option value="clic" disabled={!hasLinkBefore(panel.i)}>Solo si pulsó el enlace</option>
                  </select>
                  {!hasLinkBefore(panel.i) && <p className="text-xs text-gray-500 mt-1">Para decidir por el enlace, un correo anterior tiene que llevarlo («+ Enlace» al escribirlo).</p>}
                </div>
                <div className="flex justify-end"><button type="button" className="btn-primary" onClick={() => setPanel(null)}>Hecho</button></div>
              </div>
            </Panel>
          )}
          {panel?.kind === 'goal' && (
            <Panel title="Cuándo sale de la campaña" onClose={() => setPanel(null)}>
              <div className="space-y-3 text-sm text-gray-700">
                <ul className="pl-4 list-disc space-y-1">
                  <li>Si responde por correo o por WhatsApp: se para y te llega un aviso.</li>
                  <li>Si pulsa «no me escribas más»: se para y pasa a la lista de no molestar.</li>
                  <li>Si lo marcas como cita, no interesado o descartado.</li>
                  <li>Al terminar los mensajes.</li>
                </ul>
                <div><label className="label">Envíos al día como mucho</label><input className="input w-28" type="number" min={1} max={50} value={seq.daily_limit} onChange={e => edit({ daily_limit: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })}/></div>
                <p className="text-xs text-gray-500">Los mensajes salen de lunes a viernes de 9 a 19 h, espaciados. Pocos al día y repartidos ayudan a que no acaben en spam.</p>
                <div className="flex justify-end"><button type="button" className="btn-primary" onClick={() => setPanel(null)}>Hecho</button></div>
              </div>
            </Panel>
          )}
        </>
      )}
      {enroll && <EnrollModal seqId={cid} body={enroll} onClose={() => { if (pending && enroll.ids?.length === 1 && enroll.ids[0] === pending.id) clearPending(); setEnroll(null); }}/>}
    </div>
  );
}
