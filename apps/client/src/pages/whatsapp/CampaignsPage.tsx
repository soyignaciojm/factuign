import { useEffect, useRef, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/utils';
import { DASH, count, hours, money, moneyFine, pct, times, toNumber } from './format';
import { BadgeCheck, BarChart3, Lightbulb, Sparkles, Undo2, Wallet, Plus, Trash2, Loader2, Save, Check, Copy, Play, Pause, ArrowUp, ArrowDown, Upload, Image, Video, Mic, FileText, Type, AlertTriangle, Send, Users, X, Zap, Hourglass, Flag, GitBranch, Webhook, MessageCircle, Link2, UserPlus, Tag, ChevronLeft, ChevronRight, KeyRound, LogOut } from 'lucide-react';

type Mode = 'delay' | 'day' | 'date';
type Media = '' | 'image' | 'video' | 'audio' | 'document';
interface Step { id: string; when: { mode: Mode; minutes?: number; day?: number; time?: string; date?: string }; text: string; media_type: Media; media_url: string; buttons: string[]; tag?: string; tpl?: { name: string; status: string; reason?: string }; }
interface Tags { enter: string; reply: string; button: string; done: string; }
interface Campaign {
  id: string; name: string; status: 'draft' | 'active' | 'paused'; steps: Step[]; entry: { webhook?: boolean; direct?: boolean; link_slug?: string; keyword?: string }; keyword_url: string; created_at: string; tags: Partial<Tags>;
  stop_on_reply: boolean; agent_replies: boolean; webhook_url: string; stop_url: string; problems: string[]; funnel: number[]; in_systeme: number; replied: number; clicked: number;
  counts: { total: number; active: number; waiting: number; done: number; stopped: number; failed: number };
  goal?: Goal; currency?: string; cost_per_message?: number | null; budget_limit?: number | null; paused_reason?: string | null;
  conversion_url?: string; results?: Results; analysis?: Analysis | null; analysis_at?: string | null;
}
type GoalType = 'purchase' | 'booking' | 'reply' | 'manual';
interface Goal { type: GoalType; label: string; value: number | null }
interface Results {
  ready: boolean; goal: Goal; currency: string; people: number; converted: number; rate: number | null; revenue: number; paid_messages: number;
  cost: number | null; cost_currency: string; cost_estimated: boolean; cost_basis: 'real' | 'estimated' | 'mixed' | 'none' | 'unknown';
  cost_per_lead: number | null; cost_per_conversion: number | null; profit: number | null; roi: number | null; currency_mismatch: boolean;
  avg_hours_to_convert: number | null; budget_limit: number | null; budget_spent: number | null; paused_reason: string | null;
}
interface Recommendation { step: number | null; step_id: string; problem: string; evidence: string; change: string; alt_text: string }
interface Analysis { summary: string; recommendations: Recommendation[]; people: number; at: string }
const GOALS: Record<GoalType, { label: string; hint: string }> = {
  purchase: { label: 'Compra', hint: 'Cuenta cuando llega el aviso de conversión o el de salida (por ejemplo, la etiqueta «ha comprado» de Systeme.io).' },
  booking: { label: 'Reserva de cita', hint: 'Cuenta cuando la persona confirma una cita reservada por el agente.' },
  reply: { label: 'Que conteste', hint: 'Cuenta en cuanto la persona contesta a un mensaje de la campaña.' },
  manual: { label: 'Solo a mano', hint: 'Solo cuenta cuando alguien del equipo pulsa «Ha cerrado».' },
};
const SOURCE: Record<string, string> = { systeme: 'por aviso', agenda: 'por cita', reply: 'al contestar', manual: 'a mano' };
const CURRENCIES = ['EUR', 'USD', 'GBP', 'MXN', 'COP', 'ARS', 'CLP', 'PEN'];
interface Contact { converted_at?: string | null; conversion_value?: number | null; conversion_source?: string | null; paid_messages?: number; cost?: number | null; cost_currency?: string; cost_estimated?: boolean; id: string; phone: string; name: string | null; email: string | null; source: string; fields?: Record<string, string>; step: number; status: string; next_at: string | null; last_error: string | null; replied_at: string | null; clicked_at: string | null; created_at: string; log: { step: number; what: string; at: string }[]; }

const errorText = (e: any) => { const m = e?.response?.data?.message; return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido guardar.'); };
const uid = () => Math.random().toString(36).slice(2, 8);
const STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: 'Borrador', cls: 'bg-gray-100 text-gray-600' }, active: { label: 'En marcha', cls: 'bg-emerald-100 text-emerald-700' }, paused: { label: 'En pausa', cls: 'bg-amber-100 text-amber-700' },
};
const TPL: Record<string, { label: string; cls: string }> = {
  APPROVED: { label: 'Plantilla aprobada', cls: 'bg-emerald-100 text-emerald-700' }, PENDING: { label: 'Plantilla en revisión', cls: 'bg-amber-100 text-amber-700' },
  REJECTED: { label: 'Plantilla rechazada', cls: 'bg-red-100 text-red-700' }, ERROR: { label: 'No se pudo crear la plantilla', cls: 'bg-red-100 text-red-700' },
};
const CONTACT: Record<string, string> = { active: 'En curso', waiting: 'Esperando a que pulse o conteste', done: 'Terminó', stopped: 'Detenido', failed: 'Con error' };
const MEDIA: { key: Media; label: string; Icon: typeof Type; accept: string }[] = [
  { key: '', label: 'Solo texto', Icon: Type, accept: '' }, { key: 'image', label: 'Imagen', Icon: Image, accept: 'image/jpeg,image/png' },
  { key: 'video', label: 'Vídeo', Icon: Video, accept: 'video/mp4' }, { key: 'audio', label: 'Audio', Icon: Mic, accept: 'audio/ogg,audio/mpeg,audio/mp4,audio/aac,.ogg,.opus,.mp3,.m4a' },
  { key: 'document', label: 'PDF', Icon: FileText, accept: 'application/pdf' },
];
const whenText = (s: Step, i: number) => s.when.mode === 'date' ? `El ${s.when.date ? formatDate(s.when.date) : '(sin fecha)'} a las ${s.when.time}`
  : s.when.mode === 'day' ? `${s.when.day === 0 ? 'El día que entra' : `${s.when.day} ${s.when.day === 1 ? 'día' : 'días'} después de entrar`}, a las ${s.when.time}`
  : !s.when.minutes ? (i === 0 ? 'Nada más entrar' : 'Justo después del anterior')
  : `${s.when.minutes! % 1440 === 0 ? `${s.when.minutes! / 1440} día(s)` : s.when.minutes! % 60 === 0 ? `${s.when.minutes! / 60} h` : `${s.when.minutes} min`} después ${i === 0 ? 'de entrar' : 'del anterior'}`;

const waitText = (s: Step, i: number) => s.when.mode === 'date' ? `Esperar hasta el ${s.when.date ? formatDate(s.when.date) : '(sin fecha)'} a las ${s.when.time}`
  : s.when.mode === 'day' ? (s.when.day === 0 ? `Esperar hasta las ${s.when.time} del día que entra` : `Esperar hasta el día ${s.when.day}, a las ${s.when.time}`)
  : `Esperar ${s.when.minutes! % 1440 === 0 ? `${s.when.minutes! / 1440} ${s.when.minutes === 1440 ? 'día' : 'días'}` : s.when.minutes! % 60 === 0 ? `${s.when.minutes! / 60} h` : `${s.when.minutes} min`}${i === 0 ? ' desde que entra' : ''}`;

function CopyLine({ label, value }: { label: string; value: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div>
      <p className="label">{label}</p>
      <div className="flex items-center gap-2">
        <code className="flex-1 min-w-0 truncate rounded-lg border border-gray-100 bg-gray-50 px-3 py-2 text-xs text-gray-700">{value}</code>
        <button type="button" className="btn-ghost text-xs py-1.5 px-3 shrink-0" onClick={async () => { await navigator.clipboard.writeText(value); setOk(true); setTimeout(() => setOk(false), 1800); }}>
          {ok ? <><Check size={13}/> Copiado</> : <><Copy size={13}/> Copiar</>}
        </button>
      </div>
    </div>
  );
}

function WhenFields({ step, index, onChange }: { step: Step; index: number; onChange: (p: Partial<Step>) => void }) {
  return (
    <div className="grid sm:grid-cols-2 gap-3">
      <div className="sm:col-span-2">
        <label className="label" htmlFor={`w-${step.id}`}>Cuánto se espera antes del siguiente mensaje</label>
        <select id={`w-${step.id}`} className="input" value={step.when.mode}
          onChange={e => { const mode = e.target.value as Mode; onChange({ when: mode === 'delay' ? { mode, minutes: 60 } : mode === 'day' ? { mode, day: index === 0 ? 0 : 1, time: '10:00' } : { mode, date: '', time: '10:00' } }); }}>
          <option value="delay">Un tiempo (minutos, horas o días)</option>
          <option value="day">Hasta un día contado desde que entra, a una hora</option>
          <option value="date">Hasta una fecha y hora concretas</option>
        </select>
      </div>
      {step.when.mode === 'delay' && (
        <div className="sm:col-span-2">
          <label className="label" htmlFor={`m-${step.id}`}>Minutos (60 = 1 hora · 1440 = 1 día)</label>
          <input id={`m-${step.id}`} type="number" min={0} className="input" value={step.when.minutes ?? 0} onChange={e => onChange({ when: { ...step.when, minutes: Math.max(0, Number(e.target.value) || 0) } })}/>
        </div>
      )}
      {step.when.mode === 'day' && (
        <div>
          <label className="label" htmlFor={`d-${step.id}`}>Día (0 = el mismo día que entra)</label>
          <input id={`d-${step.id}`} type="number" min={0} className="input" value={step.when.day ?? 0} onChange={e => onChange({ when: { ...step.when, day: Math.max(0, Number(e.target.value) || 0) } })}/>
        </div>
      )}
      {step.when.mode === 'date' && (
        <div>
          <label className="label" htmlFor={`f-${step.id}`}>Fecha</label>
          <input id={`f-${step.id}`} type="date" className="input" value={step.when.date ?? ''} onChange={e => onChange({ when: { ...step.when, date: e.target.value } })}/>
        </div>
      )}
      {step.when.mode !== 'delay' && (
        <div>
          <label className="label" htmlFor={`t-${step.id}`}>Hora</label>
          <input id={`t-${step.id}`} type="time" className="input" value={step.when.time ?? '10:00'} onChange={e => onChange({ when: { ...step.when, time: e.target.value } })}/>
        </div>
      )}
    </div>
  );
}

function MessageFields({ step, onChange }: { step: Step; onChange: (p: Partial<Step>) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const kind = MEDIA.find(m => m.key === step.media_type)!;
  const upload = async (f: File) => {
    setErr(''); setBusy(true);
    try {
      const r = await api.post('/campaigns/media', f, { params: { name: f.name, type: f.type }, headers: { 'Content-Type': 'application/octet-stream' }, transformRequest: [(d: any) => d] });
      onChange({ media_url: r.data.url });
    } catch (e: any) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      <fieldset>
        <legend className="label">Qué se envía</legend>
        <div className="flex flex-wrap gap-2">
          {MEDIA.map(m => (
            <button key={m.key || 'text'} type="button" aria-pressed={step.media_type === m.key} onClick={() => onChange({ media_type: m.key, media_url: step.media_type === m.key ? step.media_url : '' })}
              className={`text-sm px-3 py-1.5 rounded-full border inline-flex items-center gap-1.5 ${step.media_type === m.key ? 'font-semibold text-white border-transparent' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
              style={step.media_type === m.key ? { background: 'var(--primary)' } : undefined}>
              <m.Icon size={14}/> {m.label}
            </button>
          ))}
        </div>
      </fieldset>

      {step.media_type && (
        <div className="flex items-center gap-3 flex-wrap">
          <input ref={file} type="file" accept={kind.accept} className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }}/>
          <button type="button" className="btn-outline text-sm" disabled={busy} onClick={() => file.current?.click()}>
            {busy ? <Loader2 size={15} className="animate-spin"/> : <Upload size={15}/>} {step.media_url ? 'Cambiar archivo' : 'Subir archivo'}
          </button>
          {step.media_url && <a href={step.media_url} target="_blank" rel="noopener noreferrer" className="text-xs underline" style={{ color: 'var(--primary)' }}>Ver el archivo subido</a>}
          <span className="text-xs text-gray-400">{step.media_type === 'image' ? 'JPG o PNG, hasta 5 MB' : step.media_type === 'video' ? 'MP4, hasta 16 MB' : step.media_type === 'audio' ? 'OGG (sale como nota de voz), MP3 o M4A, hasta 16 MB' : 'PDF'}</span>
          {err && <span className="text-xs text-red-600 w-full">{err}</span>}
        </div>
      )}

      <div>
        <label className="label" htmlFor={`x-${step.id}`}>Texto del mensaje</label>
        <textarea id={`x-${step.id}`} rows={4} maxLength={1000} className="input" value={step.text} onChange={e => onChange({ text: e.target.value })}
          placeholder="Hola {{nombre}}, te dejo el enlace: https://…"/>
        <p className="text-xs text-gray-400 mt-1">Puedes pegar enlaces y usar variables: {'{{nombre}}'}, {'{{email}}'} o cualquier campo que llegue de Systeme.io, por ejemplo {'{{ciudad}}'}.</p>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <p className="label">Botones de respuesta {step.media_type === 'audio' ? '(al menos uno con audio)' : '(opcional, hasta 3)'}</p>
          <div className="space-y-2">
            {(step.buttons ?? []).map((b, n) => (
              <div key={n} className="flex items-center gap-2">
                <input aria-label={`Texto del botón ${n + 1}`} className="input" maxLength={25} value={b} placeholder={step.media_type === 'audio' ? 'Escuchar audio' : 'Me interesa'}
                  onChange={e => onChange({ buttons: step.buttons.map((x, k) => k === n ? e.target.value : x) })}/>
                <button type="button" className="btn-ghost p-2 hover:text-red-600" aria-label={`Quitar el botón ${n + 1}`} onClick={() => onChange({ buttons: step.buttons.filter((_, k) => k !== n) })}><Trash2 size={14}/></button>
              </div>
            ))}
          </div>
          {(step.buttons ?? []).length < 3 && <button type="button" className="btn-ghost text-xs mt-2" onClick={() => onChange({ buttons: [...(step.buttons ?? []), ''] })}><Plus size={13}/> Añadir botón</button>}
        </div>
        <div>
          <label className="label" htmlFor={`g-${step.id}`}>Etiqueta en Systeme.io al recibirlo (opcional)</label>
          <input id={`g-${step.id}`} className="input" maxLength={60} value={step.tag ?? ''} onChange={e => onChange({ tag: e.target.value })} placeholder="recibio-video-1"/>
        </div>
      </div>
      {step.media_type === 'audio' && <p className="text-xs text-gray-500">WhatsApp no deja enviar audio a quien lleva más de 24 h sin escribir. En ese caso le llega este texto con el botón y, al pulsarlo, recibe el audio.</p>}
    </div>
  );
}

/** Ventana emergente con el mismo aspecto que el resto de fichas. */
function Modal({ title, hint, Icon, onClose, onBack, children, wide }: { title: string; hint?: string; Icon?: typeof Zap; onClose: () => void; onBack?: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-start justify-center z-50 p-4 overflow-y-auto" role="dialog" aria-modal="true" aria-label={title} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`bg-white rounded-2xl w-full ${wide ? 'max-w-2xl' : 'max-w-xl'} my-8 p-6`}>
        <div className="flex items-start gap-3 mb-4">
          {onBack && <button type="button" className="btn-ghost p-1.5 -ml-1" aria-label="Volver" onClick={onBack}><ChevronLeft size={18}/></button>}
          {Icon && <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}><Icon size={18}/></span>}
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-bold text-gray-900 leading-tight">{title}</h3>
            {hint && <p className="text-sm text-gray-500">{hint}</p>}
          </div>
          <button type="button" className="btn-ghost p-1.5" aria-label="Cerrar" onClick={onClose}><X size={18}/></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Opción de una lista de elección (tipo de disparador o de etapa). */
function Choice({ Icon, title, text, tone, disabled, onClick }: { Icon: typeof Zap; title: string; text: string; tone: string; disabled?: boolean; onClick?: () => void }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      className={`w-full text-left flex items-start gap-3 rounded-xl px-3 py-3 ${disabled ? 'opacity-50 cursor-not-allowed' : 'hover:bg-gray-50'}`}>
      <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${tone}`}><Icon size={18}/></span>
      <span className="min-w-0"><span className="block font-semibold text-gray-900">{title}</span><span className="block text-sm text-gray-500">{text}</span></span>
    </button>
  );
}

const Line = () => <div className="w-px h-6 bg-gray-300" aria-hidden="true"/>;
function AddButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label}
      className="w-8 h-8 rounded-full border border-dashed border-gray-400 bg-white text-gray-500 flex items-center justify-center hover:border-[var(--primary)] hover:text-[var(--primary)] hover:scale-110 transition-transform">
      <Plus size={15}/>
    </button>
  );
}

function Contacts({ campaign }: { campaign: Campaign }) {
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery<Contact[]>({ queryKey: ['campaign-contacts', campaign.id], queryFn: () => api.get(`/campaigns/${campaign.id}/contacts`).then(r => r.data), refetchInterval: 30000 });
  const [phone, setPhone] = useState(''); const [name, setName] = useState('');
  const refresh = () => { qc.invalidateQueries({ queryKey: ['campaign-contacts', campaign.id] }); qc.invalidateQueries({ queryKey: ['campaigns'] }); };
  const add = useMutation({ mutationFn: () => api.post(`/campaigns/${campaign.id}/contacts`, { phone, name }), onSuccess: () => { setPhone(''); setName(''); refresh(); } });
  const stop = useMutation({ mutationFn: (id: string) => api.put(`/campaigns/contacts/${id}/stop`), onSuccess: refresh });
  const ready = !!campaign.results?.ready;
  const cur = campaign.results?.currency ?? 'EUR';
  const [marking, setMarking] = useState<{ id: string; value: string } | null>(null);
  const convert = useMutation({ mutationFn: (m: { id: string; value: string }) => api.put(`/campaigns/contacts/${m.id}/convert`, { value: toNumber(m.value) }), onSuccess: () => { setMarking(null); refresh(); } });
  const unconvert = useMutation({ mutationFn: (id: string) => api.put(`/campaigns/contacts/${id}/unconvert`), onSuccess: refresh });
  return (
    <section className="card p-5">
      <h3 className="font-semibold text-gray-900 flex items-center gap-2"><Users size={16}/> Personas en la campaña</h3>
      <div className="flex flex-wrap gap-x-6 gap-y-2 mt-3 text-sm">
        {campaign.steps.map((_s, i) => (
          <div key={i}><span className="text-gray-400 text-xs uppercase tracking-wide">Envío {i + 1}</span><p className="font-semibold text-gray-900">{campaign.funnel?.[i] ?? 0}</p></div>
        ))}
        <div><span className="text-gray-400 text-xs uppercase tracking-wide">En Systeme.io</span><p className="font-semibold text-gray-900">{campaign.in_systeme ?? 0} de {campaign.counts.total}</p></div>
        <div><span className="text-gray-400 text-xs uppercase tracking-wide">Pulsaron un botón</span><p className="font-semibold text-gray-900">{campaign.clicked}</p></div>
        <div><span className="text-gray-400 text-xs uppercase tracking-wide">Contestaron</span><p className="font-semibold text-gray-900">{campaign.replied}</p></div>
        <div><span className="text-gray-400 text-xs uppercase tracking-wide">Terminaron</span><p className="font-semibold text-gray-900">{campaign.counts.done}</p></div>
      </div>
      <div className="flex flex-wrap items-end gap-2 mt-4">
        <div><label className="label" htmlFor="cc-ph">Añadir a mano · teléfono</label><input id="cc-ph" className="input" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+34600111222"/></div>
        <div><label className="label" htmlFor="cc-nm">Nombre</label><input id="cc-nm" className="input" value={name} onChange={e => setName(e.target.value)} placeholder="Laura Peña"/></div>
        <button type="button" className="btn-outline text-sm" disabled={!phone || add.isPending} onClick={() => add.mutate()}><Plus size={15}/> Añadir</button>
        {add.isError && <span className="text-sm text-red-600">{errorText(add.error)}</span>}
        {add.data?.data?.ok === false && <span className="text-sm text-amber-700">{add.data.data.reason === 'already' ? 'Ya estaba en la campaña.' : add.data.data.reason === 'inactive' ? 'Pon la campaña en marcha antes de añadir personas.' : 'No se ha podido añadir.'}</span>}
      </div>
      {(convert.isError || unconvert.isError) && <p className="text-sm text-red-600 mt-2">{errorText(convert.error ?? unconvert.error)}</p>}
      {isLoading ? <Loader2 className="animate-spin text-gray-300 mt-4" size={18}/> : data.length === 0 ? <p className="text-sm text-gray-400 mt-4">Todavía no ha entrado nadie.</p> : (
        <div className="overflow-x-auto mt-4">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-gray-400 border-b border-gray-100">
              <th className="py-2 pr-3">Persona</th><th className="py-2 pr-3">Va por</th><th className="py-2 pr-3">Estado</th>{ready && <><th className="py-2 pr-3 text-right">Coste</th><th className="py-2 pr-3">Resultado</th></>}<th className="py-2"/>
            </tr></thead>
            <tbody className="divide-y divide-gray-50">
              {data.map(c => (
                <tr key={c.id} title={(c.log ?? []).map(l => `Envío ${l.step}: ${l.what}`).join('\n')}>
                  <td className="py-2 pr-3 max-w-[15rem]"><p className="font-medium text-gray-900 truncate">{c.name || c.phone}</p><p className="text-xs text-gray-400 truncate">{c.name ? c.phone : ''}{c.email ? ` · ${c.email}` : ''}</p>
                    {c.source === 'webhook' || c.fields?._systeme_at
                      ? <span className="inline-block mt-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">Registrado en Systeme.io</span>
                      : <span className="inline-block mt-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-700" title="Entró escribiendo al WhatsApp. Cuando se apunte a tu formulario de Systeme.io con este mismo teléfono, se completará sola.">Aún sin registrar en Systeme.io</span>}</td>
                  <td className="py-2 pr-3 text-gray-700">{c.status === 'done' ? 'Todos' : `Envío ${Math.min(c.step + 1, campaign.steps.length)} de ${campaign.steps.length}`}{c.clicked_at ? ' · pulsó' : ''}{c.replied_at ? ' · contestó' : ''}</td>
                  <td className="py-2 pr-3"><span className={c.status === 'failed' ? 'text-red-600' : 'text-gray-700'}>{CONTACT[c.status] ?? c.status}</span>{c.last_error && c.status !== 'done' ? <p className="text-xs text-gray-400 max-w-[14rem] break-words">{c.last_error}</p> : null}
                    {c.next_at && c.status === 'active' ? <p className="text-xs text-gray-400">Siguiente: {new Date(c.next_at).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p> : null}</td>
                  {ready && <>
                    <td className="py-2 pr-3 text-right whitespace-nowrap text-gray-700" title={c.paid_messages ? `${c.paid_messages} ${c.paid_messages === 1 ? 'mensaje de pago' : 'mensajes de pago'} (plantillas enviadas fuera de las 24 h)` : 'Ningún mensaje de pago'}>
                      {c.paid_messages ? <>{moneyFine(c.cost, c.cost_currency ?? cur)}{c.cost_estimated && c.cost != null ? <span className="block text-[11px] text-amber-700">estimado</span> : null}</> : DASH}
                    </td>
                    <td className="py-2 pr-3">
                      {c.converted_at ? (
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 inline-flex items-center gap-1 whitespace-nowrap" title={`${formatDateTime(c.converted_at)} · ${SOURCE[c.conversion_source ?? ''] ?? ''}`}><BadgeCheck size={12}/> Cerró{c.conversion_value != null ? ` · ${money(Number(c.conversion_value), cur)}` : ''}</span>
                          <button type="button" className="btn-ghost p-1" title="Desmarcar (no vuelve a la secuencia)" aria-label={`Desmarcar el cierre de ${c.name || c.phone}`} disabled={unconvert.isPending} onClick={() => unconvert.mutate(c.id)}><Undo2 size={13}/></button>
                        </div>
                      ) : marking?.id === c.id ? (
                        <form className="flex items-center gap-1" onSubmit={e => { e.preventDefault(); convert.mutate(marking); }}>
                          <input autoFocus aria-label="Importe del cierre (opcional)" inputMode="decimal" className="input text-xs py-1 px-2 w-24" placeholder={`Importe ${cur}`} value={marking.value} onChange={e => setMarking({ id: c.id, value: e.target.value })}/>
                          <button type="submit" className="btn-primary text-xs py-1 px-2" disabled={convert.isPending} aria-label="Confirmar el cierre"><Check size={13}/></button>
                          <button type="button" className="btn-ghost p-1" aria-label="Cancelar" onClick={() => setMarking(null)}><X size={13}/></button>
                        </form>
                      ) : (
                        <button type="button" className="btn-ghost text-xs py-1 px-2 whitespace-nowrap" title="Marcar que ha cumplido el objetivo. Deja de recibir la secuencia." onClick={() => setMarking({ id: c.id, value: campaign.results?.goal.value != null ? String(campaign.results.goal.value).replace('.', ',') : '' })}><BadgeCheck size={13}/> Ha cerrado</button>
                      )}
                    </td>
                  </>}
                  <td className="py-2 text-right">{['active', 'waiting'].includes(c.status) && <button type="button" className="btn-ghost text-xs py-1 px-2 whitespace-nowrap" onClick={() => stop.mutate(c.id)}><X size={13}/> Sacar</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Una cifra principal. El texto parte o se trunca: nunca desborda la tarjeta. */
function Stat({ label, value, note, tone }: { label: string; value: string; note?: React.ReactNode; tone?: 'good' | 'bad' }) {
  return (
    <div className="card p-3 min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 truncate" title={label}>{label}</p>
      <p className={`text-lg font-bold leading-tight mt-1 break-words ${tone === 'good' ? 'text-emerald-700' : tone === 'bad' ? 'text-red-600' : 'text-gray-900'}`}>{value}</p>
      {note ? <p className="text-[11px] text-gray-500 mt-0.5 break-words">{note}</p> : null}
    </div>
  );
}

const Estimated = () => <span className="inline-block text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">estimado</span>;

/** Resultados de la campaña y los ajustes de los que dependen (objetivo, precio por mensaje y tope de gasto). */
function ResultsSection({ campaign, c, set }: { campaign: Campaign; c: Campaign; set: (p: Partial<Campaign>) => void }) {
  const r = campaign.results;
  if (!r) return null;
  if (!r.ready) return (
    <section className="card p-5">
      <h3 className="font-semibold text-gray-900 flex items-center gap-2"><BarChart3 size={16}/> Resultados</h3>
      <p className="text-sm text-amber-800 flex gap-2 mt-2"><AlertTriangle size={14} className="mt-0.5 shrink-0"/>Para ver la conversión y el coste falta aplicar la actualización 035 de la base de datos. La campaña funciona igual sin ella.</p>
    </section>
  );
  const goal: Goal = c.goal ?? r.goal;
  const cur = c.currency ?? r.currency;
  const costNote = r.cost_basis === 'unknown' ? 'Pon el precio por mensaje para estimarlo'
    : r.cost_basis === 'none' ? 'Ningún mensaje de pago todavía'
    : <>{r.cost_estimated ? <><Estimated/> </> : 'Real, confirmado por WhatsApp · '}{count(r.paid_messages)} {r.paid_messages === 1 ? 'mensaje de pago' : 'mensajes de pago'}</>;
  return (
    <section className="card p-5" aria-label="Resultados de la campaña">
      <div className="flex items-center gap-2 flex-wrap">
        <h3 className="font-semibold text-gray-900 flex items-center gap-2"><BarChart3 size={16}/> Resultados</h3>
        <span className="text-xs text-gray-500 min-w-0 truncate">Objetivo: {r.goal.label}</span>
      </div>
      {r.paused_reason && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2 mt-3 flex gap-2 break-words"><Wallet size={15} className="mt-0.5 shrink-0"/><span className="min-w-0">{r.paused_reason}</span></p>}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
        <Stat label="Personas" value={count(r.people)} note="Entraron en la campaña"/>
        <Stat label="Cerraron" value={count(r.converted)} note={r.avg_hours_to_convert != null ? `De media en ${hours(r.avg_hours_to_convert)}` : 'Cumplieron el objetivo'}/>
        <Stat label="Conversión" value={pct(r.rate)} note={r.people ? `${count(r.converted)} de ${count(r.people)}` : 'Todavía no ha entrado nadie'}/>
        <Stat label="Ingresos" value={r.converted ? money(r.revenue, r.currency) : DASH} note={r.converted && !r.revenue ? 'Cierres sin importe' : undefined}/>
        <Stat label="Coste" value={moneyFine(r.cost, r.cost_currency)} note={costNote}/>
        <Stat label="Coste por persona" value={moneyFine(r.cost_per_lead, r.cost_currency)} note={r.cost_estimated && r.cost_per_lead != null ? <Estimated/> : undefined}/>
        <Stat label="Coste por venta" value={moneyFine(r.cost_per_conversion, r.cost_currency)} note={r.cost_estimated && r.cost_per_conversion != null ? <Estimated/> : r.converted ? undefined : 'Sin cierres todavía'}/>
        <Stat label="Rentabilidad" value={money(r.profit, r.currency)} tone={r.profit == null ? undefined : r.profit >= 0 ? 'good' : 'bad'}
          note={r.profit != null ? (r.roi != null ? <>Ingresos {times(r.roi)} el coste{r.cost_estimated ? <> <Estimated/></> : null}</> : undefined) : r.currency_mismatch ? `El coste viene en ${r.cost_currency} y los ingresos en ${r.currency}: no se mezclan` : 'Ingresos menos coste'}/>
      </div>

      <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3 mt-5 pt-4 border-t border-gray-100">
        <div>
          <label className="label" htmlFor="rs-goal">Qué cuenta como conversión</label>
          <select id="rs-goal" className="input" value={goal.type} onChange={e => { const type = e.target.value as GoalType; set({ goal: { ...goal, type, label: !goal.label || Object.values(GOALS).some(g => g.label === goal.label) || goal.label === 'Respuesta' || goal.label === 'Cierre marcado a mano' ? GOALS[type].label : goal.label } }); }}>
            {(Object.keys(GOALS) as GoalType[]).map(k => <option key={k} value={k}>{GOALS[k].label}</option>)}
          </select>
          <p className="text-xs text-gray-500 mt-1">{GOALS[goal.type].hint} Siempre puedes marcarla a mano.</p>
        </div>
        <div className="grid grid-cols-2 gap-3 content-start">
          <div className="min-w-0"><label className="label" htmlFor="rs-label">Nombre del objetivo</label><input id="rs-label" className="input" maxLength={60} value={goal.label} onChange={e => set({ goal: { ...goal, label: e.target.value } })} placeholder="Matrícula"/></div>
          <div className="min-w-0"><label className="label" htmlFor="rs-value">Importe por defecto</label><NumberInput id="rs-value" value={goal.value} onChange={value => set({ goal: { ...goal, value } })} placeholder="Sin importe"/></div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0"><label className="label" htmlFor="rs-cpm">Precio por mensaje</label><NumberInput id="rs-cpm" value={c.cost_per_message ?? null} onChange={v => set({ cost_per_message: v })} placeholder="0,05"/></div>
          <div className="min-w-0"><label className="label" htmlFor="rs-cur">Moneda</label><select id="rs-cur" className="input" value={cur} onChange={e => set({ currency: e.target.value })}>{CURRENCIES.map(k => <option key={k}>{k}</option>)}</select></div>
        </div>
        <div>
          <label className="label" htmlFor="rs-budget">Tope de gasto (opcional)</label>
          <NumberInput id="rs-budget" value={c.budget_limit ?? null} onChange={v => set({ budget_limit: v })} placeholder="Sin tope"/>
          {r.budget_limit != null && <p className="text-xs text-gray-500 mt-1">Gastado: {money(r.budget_spent, r.currency)} de {money(r.budget_limit, r.currency)}</p>}
        </div>
        <p className="text-xs text-gray-500 sm:col-span-2">WhatsApp cobra cada plantilla que se entrega a quien lleva más de 24 h sin escribir; lo que sale dentro de esas 24 h no se cobra. Cuando WhatsApp confirma la entrega se guarda el coste real de ese mensaje; hasta entonces se estima con el precio por mensaje, y la cifra lleva la marca «estimado». Al llegar al tope de gasto la campaña se pone en pausa sola.</p>
        {campaign.conversion_url && <div className="sm:col-span-2"><CopyLine label="Aviso de conversión (venta, pago, reserva): pégalo como webhook; acepta el importe" value={campaign.conversion_url}/></div>}
      </div>
    </section>
  );
}

/** Campo de importe: acepta coma decimal y deja el valor vacío como «sin dato». */
function NumberInput({ id, value, onChange, placeholder }: { id: string; value: number | null; onChange: (v: number | null) => void; placeholder?: string }) {
  const [text, setText] = useState(value == null ? '' : String(value).replace('.', ','));
  useEffect(() => { if (toNumber(text) !== value) setText(value == null ? '' : String(value).replace('.', ',')); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return <input id={id} className="input" inputMode="decimal" value={text} placeholder={placeholder} onChange={e => { setText(e.target.value); const n = toNumber(e.target.value); if (n !== null || !e.target.value.trim()) onChange(n); }}/>;
}

/** Recomendaciones del análisis. Nada se aplica solo: «Usar este texto» solo rellena el mensaje en el editor. */
function Recommendations({ campaign, minPeople, onUse }: { campaign: Campaign; minPeople: number; onUse: (rec: Recommendation) => void }) {
  const qc = useQueryClient();
  const run = useMutation({ mutationFn: () => api.post(`/campaigns/${campaign.id}/analyze`), onSuccess: () => qc.invalidateQueries({ queryKey: ['campaigns'] }) });
  const r = campaign.results;
  if (!r?.ready) return null;
  const missing = Math.max(0, minPeople - r.people);
  const an = campaign.analysis;
  const exists = (rec: Recommendation) => campaign.steps.some((s, i) => s.id === rec.step_id || i + 1 === rec.step);
  return (
    <section className="card p-5" aria-label="Recomendaciones">
      <div className="flex items-start gap-3 flex-wrap">
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-gray-900 flex items-center gap-2"><Lightbulb size={16}/> Recomendaciones</h3>
          <p className="text-sm text-gray-500 mt-1" aria-live="polite">
            {run.isPending ? 'Analizando la campaña…'
              : missing > 0 ? `${missing === 1 ? 'Falta 1 persona' : `Faltan ${count(missing)} personas`} para poder analizarla (mínimo ${count(minPeople)}; ahora hay ${count(r.people)}).`
              : an?.at ? `Último análisis: ${formatDateTime(an.at)}, con ${count(an.people)} personas.`
              : 'Todavía no se ha analizado. Se revisan los mensajes, las esperas y las cifras de cada paso.'}
          </p>
        </div>
        <button type="button" className="btn-outline text-sm shrink-0" disabled={missing > 0 || run.isPending} onClick={() => run.mutate()}>
          {run.isPending ? <Loader2 size={15} className="animate-spin"/> : <Sparkles size={15}/>} {an?.at ? 'Volver a analizar' : 'Analizar campaña'}
        </button>
      </div>
      {run.isError && <p className="text-sm text-red-600 mt-2 break-words">{errorText(run.error)}</p>}
      {an?.at && (
        <div className="mt-4 space-y-3">
          {an.summary && <p className="text-sm text-gray-700 break-words">{an.summary}</p>}
          {(an.recommendations ?? []).length === 0 && <p className="text-sm text-gray-400">El análisis no ha propuesto cambios.</p>}
          {(an.recommendations ?? []).map((rec, i) => (
            <article key={i} className="card p-4 min-w-0">
              <div className="flex items-start gap-2 flex-wrap">
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap" style={{ background: 'var(--primary-light)', color: 'var(--primary-dark)' }}>{rec.step ? `Mensaje ${rec.step}` : 'Toda la campaña'}</span>
                <p className="text-sm font-semibold text-gray-900 min-w-0 flex-1 break-words">{rec.problem}</p>
              </div>
              {rec.evidence && <p className="text-xs text-gray-500 mt-2 break-words"><span className="font-semibold text-gray-600">Dato:</span> {rec.evidence}</p>}
              {rec.change && <p className="text-sm text-gray-700 mt-2 break-words"><span className="font-semibold">Cambio propuesto:</span> {rec.change}</p>}
              {rec.alt_text && (
                <div className="mt-3 rounded-xl border border-gray-100 bg-gray-50/70 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Texto alternativo</p>
                  <p className="text-sm text-gray-800 whitespace-pre-line break-words mt-1">{rec.alt_text}</p>
                  {exists(rec) && <button type="button" className="btn-ghost text-xs mt-2 py-1 px-2" style={{ color: 'var(--primary-dark)' }} onClick={() => onUse(rec)}><Type size={13}/> Usar este texto</button>}
                </div>
              )}
            </article>
          ))}
          <p className="text-xs text-gray-400">Las recomendaciones se calculan solo con cifras agregadas y el texto de los mensajes; no se envían nombres, teléfonos ni conversaciones. «Usar este texto» lo pone en el mensaje para que lo revises: no se guarda hasta que pulses Guardar.</p>
        </div>
      )}
    </section>
  );
}

function Editor({ campaign, waNumber, minPeople, onBack }: { campaign: Campaign; waNumber: string; minPeople: number; onBack: () => void }) {
  const qc = useQueryClient();
  const [c, setC] = useState(campaign);
  const [dirty, setDirty] = useState(false);
  useEffect(() => { setC(campaign); setDirty(false); }, [campaign.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!dirty) setC(campaign); }, [campaign]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p: Partial<Campaign>) => { setC(x => ({ ...x, ...p })); setDirty(true); };
  const done = () => { setDirty(false); qc.invalidateQueries({ queryKey: ['campaigns'] }); };
  const body = () => ({ name: c.name, steps: c.steps, entry: c.entry, tags: c.tags, stop_on_reply: c.stop_on_reply, agent_replies: c.agent_replies,
    ...(campaign.results?.ready ? { goal: c.goal, currency: c.currency, cost_per_message: c.cost_per_message ?? null, budget_limit: c.budget_limit ?? null } : {}) });
  const save = useMutation({ mutationFn: () => api.put(`/campaigns/${c.id}`, body()), onSuccess: done });
  const status = useMutation({ mutationFn: (s: Campaign['status']) => api.put(`/campaigns/${c.id}`, { ...body(), status: s }), onSuccess: done });
  const del = useMutation({ mutationFn: () => api.delete(`/campaigns/${c.id}`), onSuccess: () => { done(); onBack(); } });
  const steps = c.steps;
  const setStep = (i: number, p: Partial<Step>) => set({ steps: steps.map((s, n) => n === i ? { ...s, ...p } : s) });
  const move = (i: number, d: -1 | 1) => { const a = [...steps]; [a[i], a[i + d]] = [a[i + d], a[i]]; set({ steps: a }); };
  const tag = (k: keyof Tags, v: string) => set({ tags: { ...c.tags, [k]: v } });
  type Panel = { kind: 'add-trigger' } | { kind: 'trigger'; key: 'webhook' | 'direct' | 'link' | 'keyword' } | { kind: 'add-stage'; at: number } | { kind: 'wait'; id: string; then?: 'message' } | { kind: 'message'; id: string } | { kind: 'goal' };
  const [panel, setPanel] = useState<Panel | null>(null);
  const currentIndex = panel && (panel.kind === 'wait' || panel.kind === 'message') ? steps.findIndex(x => x.id === panel.id) : -1;
  const current = currentIndex >= 0 ? steps[currentIndex] : null;
  const triggers = [
    ...(c.entry.webhook !== false ? [{ key: 'webhook' as const, Icon: Webhook, title: 'Aviso desde Systeme.io', text: 'Formulario o etiqueta → webhook' }] : []),
    ...(c.entry.direct ? [{ key: 'direct' as const, Icon: MessageCircle, title: 'Escribe al WhatsApp por primera vez', text: 'Primer mensaje de un número nuevo' }] : []),
    ...(c.entry.keyword ? [{ key: 'keyword' as const, Icon: KeyRound, title: 'Escribe la palabra clave', text: `Enlace directo o mensaje con «${c.entry.keyword}»` }] : []),
    ...(c.entry.link_slug ? [{ key: 'link' as const, Icon: Link2, title: 'Escribe desde un enlace de WhatsApp', text: `Enlace «${c.entry.link_slug}»` }] : []),
  ];
  /** Añade un mensaje en la posición indicada; con `withWait`, primero se le pone el retraso. */
  const addMessage = (at: number, withWait: boolean) => {
    const id = uid();
    const step: Step = { id, when: withWait ? { mode: 'day', day: Math.max(1, at), time: '10:00' } : { mode: 'delay', minutes: 0 }, text: '', media_type: '', media_url: '', buttons: [] };
    set({ steps: [...steps.slice(0, at), step, ...steps.slice(at)] });
    setPanel(withWait ? { kind: 'wait', id, then: 'message' } : { kind: 'message', id });
  };
  const empty = triggers.length === 0 && steps.length === 0;
  /** «Usar este texto»: pone el texto propuesto en su mensaje y abre el mensaje para revisarlo. No guarda. */
  const applyText = (rec: Recommendation) => {
    const byId = steps.findIndex(x => x.id === rec.step_id);
    const i = byId >= 0 ? byId : (rec.step ?? 0) - 1;
    if (!steps[i] || !rec.alt_text) return;
    setStep(i, { text: rec.alt_text.slice(0, 1000) });
    setPanel({ kind: 'message', id: steps[i].id });
  };
  const st = STATUS[campaign.status];
  const pendingTpl = campaign.steps.filter(s => s.tpl && s.tpl.status !== 'APPROVED').length;

  return (
    <div className="space-y-5">
      <section className="card p-5">
        <div className="flex items-center gap-3 flex-wrap">
          <input aria-label="Nombre de la campaña" className="input max-w-sm font-semibold" value={c.name} maxLength={120} onChange={e => set({ name: e.target.value })}/>
          <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
          <span className="ml-auto flex items-center gap-2">
            <button type="button" className="btn-primary text-sm" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{save.isPending ? <Loader2 size={15} className="animate-spin"/> : <Save size={15}/>} Guardar</button>
            {campaign.status === 'active'
              ? <button type="button" className="btn-outline text-sm" disabled={status.isPending} onClick={() => status.mutate('paused')}><Pause size={15}/> Pausar</button>
              : <button type="button" className="btn-outline text-sm" disabled={status.isPending} onClick={() => status.mutate('active')}><Play size={15}/> Poner en marcha</button>}
            <button type="button" className="btn-ghost text-sm hover:text-red-600" aria-label="Eliminar la campaña" onClick={() => confirm(`¿Eliminar la campaña «${campaign.name}» y sacar a todas sus personas?`) && del.mutate()}><Trash2 size={15}/></button>
            <button type="button" className="btn-outline text-sm" onClick={() => { if (!dirty || confirm('Hay cambios sin guardar. ¿Salir sin guardarlos?')) onBack(); }}><LogOut size={15}/> Salir</button>
          </span>
        </div>
        {(save.isError || status.isError) && <p className="text-sm text-red-600 mt-2">{errorText(save.error ?? status.error)}</p>}
        {dirty && <p className="text-xs text-amber-700 mt-2">Hay cambios sin guardar. Al guardar, cada envío nuevo o cambiado se manda a WhatsApp como plantilla para que la apruebe.</p>}
        {campaign.status === 'paused' && campaign.paused_reason && <p className="text-sm text-amber-800 mt-2 flex gap-2 break-words"><Wallet size={14} className="mt-0.5 shrink-0"/><span className="min-w-0">{campaign.paused_reason}</span></p>}
        {!dirty && campaign.problems.length > 0 && <ul className="mt-3 text-sm text-amber-800 space-y-1">{campaign.problems.map((p, i) => <li key={i} className="flex gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0"/>{p}</li>)}</ul>}
        {!dirty && pendingTpl > 0 && <p className="text-xs text-gray-500 mt-2">{pendingTpl} {pendingTpl === 1 ? 'plantilla está' : 'plantillas están'} pendiente(s) de WhatsApp. Suele tardar de unos minutos a un día; mientras tanto, ese envío solo sale a quien haya escrito en las últimas 24 h.</p>}
      </section>

      {!empty && <ResultsSection campaign={campaign} c={c} set={set}/>}
      {!empty && <Recommendations campaign={campaign} minPeople={minPeople} onUse={applyText}/>}

      <section className="card p-6" aria-label="Flujo de la campaña">
        <div className="flex flex-col items-center">
          {/* Disparadores */}
          {triggers.length === 0 && (<>
            <button type="button" onClick={() => setPanel({ kind: 'add-trigger' })}
              className="w-full max-w-md rounded-2xl border-2 bg-white p-4 text-left flex items-center gap-3 hover:bg-gray-50" style={{ borderColor: 'var(--primary)' }}>
              <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}><Plus size={18}/></span>
              <span><span className="block font-semibold text-gray-900">Agregar un disparador</span><span className="block text-sm text-gray-500">¿Qué activa esta campaña?</span></span>
            </button>
            {empty && (<>
              <Line/>
              <span className="w-8 h-8 rounded-full border border-dashed border-gray-300 bg-white text-gray-300 flex items-center justify-center" aria-hidden="true"><Plus size={15}/></span>
              <p className="text-sm text-gray-500 mt-2">Agregar un disparador</p>
            </>)}
          </>)}
          {triggers.length > 0 && <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-4">
            <p className="text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 mb-3" style={{ color: 'var(--primary)' }}><Zap size={14}/> Cuando suceda esto</p>
            <div className="space-y-2">
              {triggers.map((t, n) => (
                <div key={t.key}>
                  {n > 0 && <p className="text-center text-xs text-gray-400 my-1">o</p>}
                  <div className="flex items-center gap-3 rounded-xl border border-gray-100 px-3 py-2.5">
                    <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-sky-100 text-sky-700"><t.Icon size={16}/></span>
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setPanel({ kind: 'trigger', key: t.key })}>
                      <span className="block text-sm font-semibold text-gray-900 truncate">{t.title}</span>
                      <span className="block text-xs text-gray-500 truncate">{t.text}</span>
                    </button>
                    {<button type="button" className="btn-ghost p-1.5 hover:text-red-600" aria-label={`Quitar el disparador ${t.title}`} onClick={() => set({ entry: t.key === 'webhook' ? { ...c.entry, webhook: false } : t.key === 'direct' ? { ...c.entry, direct: false } : t.key === 'keyword' ? { ...c.entry, keyword: '' } : { ...c.entry, link_slug: '' } })}><Trash2 size={14}/></button>}
                  </div>
                </div>
              ))}
            </div>
            <button type="button" className="w-full mt-3 rounded-xl border border-dashed border-gray-300 py-2 text-sm text-gray-600 hover:bg-gray-50 inline-flex items-center justify-center gap-1.5" onClick={() => setPanel({ kind: 'add-trigger' })}><Plus size={14}/> Agregar un disparador</button>
          </div>}

          {!empty && (<>
          {/* Etapas */}
          {steps.map((s, i) => {
            const wait = !(s.when.mode === 'delay' && !s.when.minutes);
            const kind = MEDIA.find(m => m.key === s.media_type)!;
            const tpl = s.tpl && TPL[s.tpl.status];
            return (
              <div key={s.id} className="flex flex-col items-center w-full">
                <Line/>
                <AddButton label={`Añadir una etapa antes del mensaje ${i + 1}`} onClick={() => setPanel({ kind: 'add-stage', at: i })}/>
                <Line/>
                {wait && (<>
                  <button type="button" onClick={() => setPanel({ kind: 'wait', id: s.id })}
                    className="inline-flex items-center gap-2 rounded-full border border-rose-200 bg-rose-50 text-rose-800 text-sm font-medium px-4 py-1.5 hover:bg-rose-100">
                    <Hourglass size={14}/> {waitText(s, i)}
                  </button>
                  <Line/>
                </>)}
                <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-4">
                  <div className="flex items-start gap-3">
                    <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 text-white" style={{ background: 'var(--primary)' }}><kind.Icon size={16}/></span>
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setPanel({ kind: 'message', id: s.id })}>
                      <span className="block text-sm font-semibold text-gray-900">Enviar {s.media_type ? kind.label.toLowerCase() : 'mensaje'} <span className="font-normal text-gray-400">· {i + 1}</span></span>
                      <span className="block text-sm text-gray-600 line-clamp-2 whitespace-pre-line">{s.text || <span className="text-amber-700">Sin texto todavía: pulsa para escribirlo</span>}</span>
                    </button>
                    <span className="flex items-center shrink-0">
                      <button type="button" className="btn-ghost p-1.5" disabled={i === 0} aria-label="Subir esta etapa" onClick={() => move(i, -1)}><ArrowUp size={14}/></button>
                      <button type="button" className="btn-ghost p-1.5" disabled={i === steps.length - 1} aria-label="Bajar esta etapa" onClick={() => move(i, 1)}><ArrowDown size={14}/></button>
                      <button type="button" className="btn-ghost p-1.5 hover:text-red-600" aria-label="Quitar esta etapa" onClick={() => set({ steps: steps.filter((_, n) => n !== i) })}><Trash2 size={14}/></button>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2 pl-12">
                    {tpl && <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${tpl.cls}`} title={s.tpl?.reason ?? s.tpl?.name}>{tpl.label}</span>}
                    {(s.buttons ?? []).filter(Boolean).map((b, n) => <span key={n} className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">Botón: {b}</span>)}
                    {s.tag && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 inline-flex items-center gap-1"><Tag size={10}/> {s.tag}</span>}
                  </div>
                </div>
              </div>
            );
          })}
          <Line/>
          <AddButton label="Añadir una etapa al final" onClick={() => setPanel({ kind: 'add-stage', at: steps.length })}/>
          {steps.length === 0 && <p className="text-sm text-gray-500 mt-2">Pulsa + para añadir el primer mensaje.</p>}
          <Line/>
          <button type="button" onClick={() => setPanel({ kind: 'goal' })} className="w-full max-w-md rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-left flex items-start gap-3 hover:bg-emerald-100">
            <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-emerald-600 text-white"><Flag size={16}/></span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-emerald-900">Objetivo: cuándo sale de la secuencia</span>
              <span className="block text-sm text-emerald-800">{c.stop_on_reply ? 'Al contestar, al terminar o cuando avise Systeme.io' : 'Al terminar los mensajes o cuando avise Systeme.io (por ejemplo, si compra)'}</span>
            </span>
          </button>
          </>)}
        </div>
      </section>

      {/* Ventanas */}
      {panel?.kind === 'add-trigger' && (
        <Modal title="Agregar un disparador" hint="Elige qué hace que una persona entre en esta campaña" Icon={Plus} onClose={() => setPanel(null)}>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 text-center my-2">Systeme.io</p>
          <Choice Icon={Webhook} tone="bg-sky-100 text-sky-700" title="Aviso desde Systeme.io" text="Se activa cuando alguien se apunta a un formulario o recibe una etiqueta" onClick={() => { set({ entry: { ...c.entry, webhook: true } }); setPanel({ kind: 'trigger', key: 'webhook' }); }}/>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 text-center my-2">WhatsApp</p>
          <Choice Icon={MessageCircle} tone="bg-emerald-100 text-emerald-700" title="Escribe al WhatsApp por primera vez" text="Se activa con el primer mensaje de un número nuevo" onClick={() => { set({ entry: { ...c.entry, direct: true } }); setPanel({ kind: 'trigger', key: 'direct' }); }}/>
          <Choice Icon={KeyRound} tone="bg-emerald-100 text-emerald-700" title="Enlace directo con palabra clave" text="Un enlace que abre tu WhatsApp con una palabra ya escrita; al enviarla, entra en la campaña" onClick={() => setPanel({ kind: 'trigger', key: 'keyword' })}/>
          <Choice Icon={Link2} tone="bg-emerald-100 text-emerald-700" title="Escribe desde un enlace de WhatsApp" text="Se activa cuando llega por un enlace concreto (anuncio, página de gracias…)" onClick={() => setPanel({ kind: 'trigger', key: 'link' })}/>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 text-center my-2">A mano</p>
          <Choice Icon={UserPlus} tone="bg-gray-100 text-gray-700" title="Añadir a una persona" text="Abajo, en «Personas en la campaña», puedes meter un teléfono a mano para probar" onClick={() => setPanel(null)}/>
        </Modal>
      )}
      {panel?.kind === 'trigger' && panel.key === 'webhook' && (
        <Modal title="Aviso desde Systeme.io" hint="Se activa cuando Systeme.io avisa de que alguien se ha apuntado" Icon={Webhook} onClose={() => setPanel(null)} onBack={() => setPanel({ kind: 'add-trigger' })}>
          <div className="space-y-3">
            <CopyLine label="Dirección para pegar en Systeme.io" value={campaign.webhook_url}/>
            <ol className="text-sm text-gray-600 list-decimal pl-5 space-y-1">
              <li>En Systeme.io crea una regla o un flujo con el disparador que quieras: «Registrado en un formulario» o «Etiqueta asignada».</li>
              <li>Como acción elige «Enviar webhook» y pega esta dirección.</li>
              <li>El formulario tiene que pedir el teléfono: sin él no se le puede escribir.</li>
            </ol>
            <p className="text-xs text-gray-500">Todos los campos que lleguen (nombre, ciudad, lo que tenga el formulario) se guardan y se pueden usar en los mensajes como variables.</p>
          </div>
        </Modal>
      )}
      {panel?.kind === 'trigger' && panel.key === 'direct' && (
        <Modal title="Escribe al WhatsApp por primera vez" hint="Cualquier número nuevo que escriba entra en esta campaña" Icon={MessageCircle} onClose={() => setPanel(null)}>
          <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={!!c.entry.direct} onChange={e => set({ entry: { ...c.entry, direct: e.target.checked } })}/> Activado</label>
          <p className="text-xs text-gray-500 mt-3">Actívalo solo en una campaña a la vez. Como la persona acaba de escribir, los primeros mensajes le llegan tal cual, también el audio.</p>
          <div className="mt-4 text-right"><button type="button" className="btn-primary text-sm" onClick={() => setPanel(null)}>Hecho</button></div>
        </Modal>
      )}
      {panel?.kind === 'trigger' && panel.key === 'keyword' && (() => {
        const kw = (c.entry.keyword ?? '').trim();
        const url = kw && waNumber ? `https://wa.me/${waNumber}?text=${encodeURIComponent(kw)}` : '';
        return (
          <Modal title="Enlace directo con palabra clave" hint="Entra quien envía un mensaje con esa palabra" Icon={KeyRound} onClose={() => setPanel(null)}>
            <div className="space-y-3">
              <div>
                <label className="label" htmlFor="ce-kw">Palabra clave</label>
                <input id="ce-kw" className="input" maxLength={40} value={c.entry.keyword ?? ''} onChange={e => set({ entry: { ...c.entry, keyword: e.target.value } })} placeholder="MASTERCLASS"/>
                <p className="text-xs text-gray-500 mt-1">Una palabra o frase corta, distinta en cada campaña. No importan mayúsculas ni acentos.</p>
              </div>
              {url ? <CopyLine label="Enlace para tu anuncio, página o código QR" value={url}/>
                : kw ? <p className="text-sm text-amber-800 flex gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0"/>El enlace aparecerá aquí cuando conectes el número de WhatsApp en Configuración → Integraciones. La palabra clave funciona igual si la persona la escribe.</p> : null}
              <p className="text-xs text-gray-500">Al pulsar el enlace se abre tu WhatsApp con la palabra ya escrita; la persona solo tiene que enviar. También entra quien la escriba a mano, aunque ya te hubiera escrito antes. Como acaba de escribir, los primeros mensajes le llegan tal cual, también el audio.</p>
            </div>
            <div className="mt-4 text-right"><button type="button" className="btn-primary text-sm" onClick={() => setPanel(null)}>Hecho</button></div>
          </Modal>
        );
      })()}
      {panel?.kind === 'trigger' && panel.key === 'link' && (
        <Modal title="Escribe desde un enlace de WhatsApp" hint="Entra quien llega por ese enlace" Icon={Link2} onClose={() => setPanel(null)}>
          <label className="label" htmlFor="ce-link">Nombre corto del enlace</label>
          <input id="ce-link" className="input" maxLength={60} value={c.entry.link_slug ?? ''} onChange={e => set({ entry: { ...c.entry, link_slug: e.target.value } })} placeholder="curso-enero"/>
          <p className="text-xs text-gray-500 mt-2">Los enlaces se crean en Configuración → Enlaces de WhatsApp. Escribe aquí el nombre corto del que quieras usar.</p>
          <div className="mt-4 text-right"><button type="button" className="btn-primary text-sm" onClick={() => setPanel(null)}>Hecho</button></div>
        </Modal>
      )}
      {panel?.kind === 'add-stage' && (
        <Modal title="Agregar una etapa" hint="Elige lo que debería hacer esta etapa" onClose={() => setPanel(null)}>
          <Choice Icon={Play} tone="bg-sky-100 text-sky-700" title="Acción: enviar un mensaje" text="Texto con enlaces y, si quieres, imagen, vídeo, audio o PDF. Se convierte solo en plantilla de WhatsApp" onClick={() => addMessage(panel.at, false)}/>
          <Choice Icon={Hourglass} tone="bg-rose-100 text-rose-700" title="Retraso" text="Esperar un tiempo, o hasta un día y una hora, antes del siguiente mensaje" onClick={() => addMessage(panel.at, true)}/>
          <Choice Icon={Flag} tone="bg-emerald-100 text-emerald-700" title="Objetivo" text="Cuándo deja de recibir la secuencia: al contestar, o cuando Systeme.io avise de que ya ha comprado" onClick={() => setPanel({ kind: 'goal' })}/>
          <Choice Icon={GitBranch} tone="bg-violet-100 text-violet-700" title="Decisión" text="Dividir el camino según si contestó o pulsó un botón. Todavía no está disponible" disabled/>
        </Modal>
      )}
      {panel?.kind === 'wait' && current && (
        <Modal title="Retraso" hint="Esperar antes de enviar el mensaje que viene después" Icon={Hourglass} onClose={() => setPanel(null)}>
          <WhenFields step={current} index={currentIndex} onChange={p => setStep(currentIndex, p)}/>
          <div className="mt-4 flex items-center justify-between">
            <button type="button" className="btn-ghost text-sm hover:text-red-600" onClick={() => { setStep(currentIndex, { when: { mode: 'delay', minutes: 0 } }); setPanel(null); }}><Trash2 size={14}/> Quitar el retraso</button>
            <button type="button" className="btn-primary text-sm" onClick={() => setPanel(panel.then === 'message' ? { kind: 'message', id: current.id } : null)}>{panel.then === 'message' ? 'Seguir con el mensaje' : 'Hecho'}</button>
          </div>
        </Modal>
      )}
      {panel?.kind === 'message' && current && (
        <Modal wide title={`Enviar mensaje · ${currentIndex + 1}`} hint="Tú escribes el mensaje y el programa lo convierte en plantilla de WhatsApp" Icon={Send} onClose={() => setPanel(null)}>
          {(current.tpl?.status === 'REJECTED' || current.tpl?.status === 'ERROR') && <p className="text-sm text-red-600 mb-3">{current.tpl.reason || 'WhatsApp no ha aceptado esta plantilla. Cambia el texto y guarda para volver a enviarla.'}</p>}
          <MessageFields step={current} onChange={p => setStep(currentIndex, p)}/>
          <div className="mt-4 text-right"><button type="button" className="btn-primary text-sm" onClick={() => setPanel(null)}>Hecho</button></div>
        </Modal>
      )}
      {panel?.kind === 'goal' && (
        <Modal title="Objetivo" hint="Cuándo deja la persona de recibir esta secuencia" Icon={Flag} onClose={() => setPanel(null)}>
          <div className="space-y-4">
            <label className="flex items-start gap-2 text-sm text-gray-700"><input type="checkbox" className="mt-0.5" checked={c.stop_on_reply} onChange={e => set({ stop_on_reply: e.target.checked })}/> Dejar de enviarle la secuencia en cuanto conteste</label>
            <CopyLine label="Aviso desde Systeme.io para sacarla (por ejemplo, al recibir la etiqueta «ha comprado»)" value={campaign.stop_url}/>
            <p className="text-xs text-gray-500">En Systeme.io: disparador «Etiqueta asignada» → acción «Enviar webhook» a esta dirección. También puedes sacar a alguien a mano desde «Personas en la campaña».</p>
            {campaign.results?.ready && <>
              <p className="text-xs text-gray-600 rounded-lg border border-gray-100 bg-gray-50 px-3 py-2">{(c.goal?.type ?? 'purchase') === 'purchase'
                ? 'Como el objetivo de esta campaña es la compra, este aviso además cuenta a la persona como venta (una sola vez). El importe solo se apunta si viene en el aviso; si no, se usa el importe por defecto del objetivo.'
                : 'Con el objetivo actual este aviso solo saca a la persona: no la cuenta como conversión. Para contarla usa el aviso de conversión.'}</p>
              {campaign.conversion_url && <CopyLine label="Aviso de conversión: la cuenta como cierre, guarda el importe y la saca" value={campaign.conversion_url}/>}
              <p className="text-xs text-gray-500">El aviso de conversión acepta el importe en un campo «amount», «price», «total» o «importe». Si la persona no está en la campaña, responde que no la ha contado y no crea nada.</p>
            </>}
          </div>
          <div className="mt-4 text-right"><button type="button" className="btn-primary text-sm" onClick={() => setPanel(null)}>Hecho</button></div>
        </Modal>
      )}

      {!empty && (<>
      <section className="card p-5 space-y-4">
        <h3 className="font-semibold text-gray-900">Cuando la persona contesta</h3>
        <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={c.agent_replies} onChange={e => set({ agent_replies: e.target.checked })}/> El agente le responde (si lo apagas, sus mensajes quedan en Chats para que contestes tú)</label>
      </section>

      <section className="card p-5">
        <h3 className="font-semibold text-gray-900">Etiquetas en Systeme.io según avanza (opcional)</h3>
        <p className="text-sm text-gray-500 mt-1 mb-4">Así ves en Systeme.io en qué punto del embudo está cada persona y puedes lanzar allí tus propias reglas. Necesita Systeme.io conectado y el correo de la persona.</p>
        <div className="grid sm:grid-cols-2 gap-3">
          {([['enter', 'Al entrar en la campaña'], ['button', 'Al pulsar un botón'], ['reply', 'Al contestar'], ['done', 'Al terminar la secuencia']] as [keyof Tags, string][]).map(([k, label]) => (
            <div key={k}><label className="label" htmlFor={`tg-${k}`}>{label}</label><input id={`tg-${k}`} className="input" maxLength={60} value={c.tags?.[k] ?? ''} onChange={e => tag(k, e.target.value)}/></div>
          ))}
        </div>
      </section>

      <Contacts campaign={campaign}/>
      </>)}
    </div>
  );
}

/** Pestañas de la sección de WhatsApp: las campañas viven dentro de Chats. */
export function ChatTabs({ current }: { current: 'chats' | 'campaigns' }) {
  const cls = (on: boolean) => `text-sm px-3 py-1.5 rounded-full inline-flex items-center gap-1.5 ${on ? 'font-semibold text-white' : 'text-gray-600 hover:bg-gray-100'}`;
  return (
    <nav className="inline-flex gap-1 rounded-full border border-gray-200 bg-white/70 p-1" aria-label="Secciones de WhatsApp">
      <Link to="/whatsapp" aria-current={current === 'chats' ? 'page' : undefined} className={cls(current === 'chats')} style={current === 'chats' ? { background: 'var(--primary)' } : undefined}><MessageCircle size={14}/> Conversaciones</Link>
      <Link to="/whatsapp/campanas" aria-current={current === 'campaigns' ? 'page' : undefined} className={cls(current === 'campaigns')} style={current === 'campaigns' ? { background: 'var(--primary)' } : undefined}><Send size={14}/> Campañas</Link>
    </nav>
  );
}

/** Campañas de WhatsApp: primero la lista con sus nombres; al entrar en una se monta su flujo. */
export default function CampaignsPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery<{ ready: boolean; wa_number: string; min_people_for_analysis?: number; campaigns: Campaign[] }>({ queryKey: ['campaigns'], queryFn: () => api.get('/campaigns').then(r => r.data), refetchInterval: 60000 });
  const [params, setParams] = useSearchParams();
  const sel = params.get('c');
  const open = (id: string | null) => setParams(id ? { c: id } : {});
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const create = useMutation({ mutationFn: () => api.post('/campaigns', { name: name.trim() }), onSuccess: r => { setNaming(false); setName(''); qc.invalidateQueries({ queryKey: ['campaigns'] }); open(r.data.id); } });
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/campaigns/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['campaigns'] }) });
  const list = data?.campaigns ?? [];
  const current = sel ? list.find(c => c.id === sel) : undefined;
  const entries = (c: Campaign) => [...(c.entry?.webhook !== false ? ['Systeme.io'] : []), ...(c.entry?.keyword ? [`Palabra «${c.entry.keyword}»`] : []), ...(c.entry?.link_slug ? [`Enlace «${c.entry.link_slug}»`] : []), ...(c.entry?.direct ? ['Primer mensaje'] : [])].join(' · ') || 'Sin disparador';

  if (sel) return (
    <div className="p-6 max-w-4xl">
      <div className="mb-4"><ChatTabs current="campaigns"/></div>
      {current ? <Editor key={current.id} campaign={current} waNumber={data?.wa_number ?? ''} minPeople={data?.min_people_for_analysis ?? 50} onBack={() => open(null)}/>
        : isLoading ? <Loader2 className="animate-spin text-gray-300" size={20}/>
        : <div className="card p-8 text-center text-sm text-gray-500">Esta campaña ya no existe. <button type="button" className="underline" onClick={() => open(null)}>Volver a la lista</button></div>}
    </div>
  );

  return (
    <div className="p-6 max-w-6xl">
      <div className="mb-4"><ChatTabs current="campaigns"/></div>
      <div className="flex items-center justify-between gap-4 mb-5">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Campañas</h1>
          <p className="text-sm text-gray-500">Secuencias de mensajes de WhatsApp que se envían solas, con día y hora, a quien se apunta.</p>
        </div>
        <button type="button" className="btn-primary" disabled={data?.ready === false} onClick={() => { create.reset(); setNaming(true); }}><Plus size={16}/> Crear</button>
      </div>
      {data?.ready === false && <div className="card p-4 flex gap-3 mb-5"><AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5"/><p className="text-sm text-amber-800">Faltan por crear las tablas de campañas en la base de datos (actualización 032).</p></div>}
      {isLoading ? <Loader2 className="animate-spin text-gray-300" size={20}/> : list.length === 0 ? (
        <div className="card p-10 text-center text-gray-400 text-sm">Todavía no hay campañas. Pulsa «Crear», ponle un nombre y entra en ella para montar los mensajes.</div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-gray-400 border-b border-gray-100">
              <th className="py-3 px-4">Nombre</th><th className="py-3 px-4">Estado</th><th className="py-3 px-4">Cómo se entra</th><th className="py-3 px-4 text-right">Mensajes</th><th className="py-3 px-4 text-right">Personas</th><th className="py-3 px-4 text-right">Conversión</th><th className="py-3 px-4 text-right">Coste</th><th className="py-3 px-4">Creada</th><th className="py-3 px-4"/>
            </tr></thead>
            <tbody className="divide-y divide-gray-50">
              {list.map(c => (
                <tr key={c.id} className="hover:bg-gray-50/60 cursor-pointer" onClick={() => open(c.id)}>
                  <td className="py-3 px-4 max-w-[16rem]"><button type="button" className="font-semibold text-left hover:underline break-words" style={{ color: 'var(--primary)' }} onClick={e => { e.stopPropagation(); open(c.id); }}>{c.name}</button></td>
                  <td className="py-3 px-4"><span className={`text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap ${STATUS[c.status].cls}`}>{STATUS[c.status].label}</span></td>
                  <td className="py-3 px-4 text-gray-600 max-w-[16rem] break-words">{entries(c)}</td>
                  <td className="py-3 px-4 text-right text-gray-700">{c.steps.length}</td>
                  <td className="py-3 px-4 text-right text-gray-700">{c.counts.total}</td>
                  <td className="py-3 px-4 text-right text-gray-700 whitespace-nowrap" title={c.results?.ready ? `${count(c.results.converted)} de ${count(c.results.people)} cumplieron el objetivo (${c.results.goal.label})` : undefined}>{c.results?.ready ? pct(c.results.rate) : DASH}</td>
                  <td className="py-3 px-4 text-right text-gray-700 whitespace-nowrap">{c.results?.ready ? <>{money(c.results.cost, c.results.cost_currency)}{c.results.cost_estimated && c.results.cost != null ? <span className="block text-[11px] text-amber-700">estimado</span> : null}</> : DASH}</td>
                  <td className="py-3 px-4 text-gray-500 whitespace-nowrap">{c.created_at ? formatDate(c.created_at) : '—'}</td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button type="button" className="btn-ghost p-1.5 hover:text-red-600" aria-label={`Eliminar la campaña ${c.name}`} onClick={e => { e.stopPropagation(); if (confirm(`¿Eliminar la campaña «${c.name}» y sacar a todas sus personas?`)) del.mutate(c.id); }}><Trash2 size={15}/></button>
                    <ChevronRight size={16} className="inline text-gray-300" aria-hidden="true"/>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {naming && (
        <Modal title="Crear una campaña" hint="Ponle un nombre; después entras en ella y montas el flujo" Icon={Plus} onClose={() => setNaming(false)}>
          <form onSubmit={e => { e.preventDefault(); if (name.trim() && !create.isPending) create.mutate(); }}>
            <label className="label" htmlFor="cn-name">Nombre de la campaña</label>
            <input id="cn-name" autoFocus className="input" maxLength={120} value={name} onChange={e => setName(e.target.value)} placeholder="Masterclass de enero"/>
            {create.isError && <p className="text-sm text-red-600 mt-2">{errorText(create.error)}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="btn-ghost text-sm" onClick={() => setNaming(false)}>Cancelar</button>
              <button type="submit" className="btn-primary text-sm" disabled={!name.trim() || create.isPending}>{create.isPending ? <Loader2 size={15} className="animate-spin"/> : <Check size={15}/>} Guardar</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
