import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import {
  Loader2, FlaskConical, X, Send, RotateCcw, Repeat, Undo2, Save, PencilLine, ChevronDown, User, ShieldCheck,
  Trash2, ListChecks, Search,
} from 'lucide-react';

interface Insight { case: string | null; known: string[]; missing: string[]; told: boolean; verified: boolean; events: { kind: string; text: string }[] }
interface Proposal { id: string; kind: 'case' | 'note' | 'fact'; summary: string; where: string; before: string; after: string }
interface Item {
  id: number;
  who: 'client' | 'agent' | 'admin' | 'config' | 'divider';
  text: string;
  insight?: Insight;
  proposal?: Proposal;
  state?: 'pending' | 'saved' | 'discarded' | 'undone';
  changeId?: string;
}
interface Note { id: string; text: string; active: boolean; at: string }
interface Persona { id: string; name: string; verified: boolean }
type Channel = 'whatsapp' | 'web';

function errorText(e: any): string {
  const m = e?.response?.data?.message;
  if (e?.response?.status === 429) return 'Vas muy deprisa. Espera unos segundos y vuelve a intentarlo.';
  return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido completar. Inténtalo de nuevo.');
}

const SAVE_WORDS = /^\s*(s[ií][,.]?\s+)?(vale[,.]?\s+)?(gu[aá]rda(lo|la|r)?|apl[ií]ca(lo|la|r)?|adelante|hazlo|conf[ií]rma(lo|r)?)\b/i;
let seq = 1;
const ask = async (message: string, _ok?: string, _danger?: boolean) => window.confirm(message);

/* ── Qué ha hecho ─────────────────────────────────────────── */

function InsightLine({ value }: { value: Insight }) {
  const [open, setOpen] = useState(value.events.length > 0);
  return (
    <div className="mt-1 text-xs text-gray-500">
      <button type="button" onClick={() => setOpen(o => !o)} className="inline-flex items-center gap-1 hover:text-gray-700">
        <ListChecks size={12}/> Qué ha hecho
        <ChevronDown size={12} className={`transition-transform ${open ? 'rotate-180' : ''}`}/>
      </button>
      {open && (
        <div className="mt-1 rounded-lg border border-gray-100 bg-white/70 p-2 space-y-1">
          <p><span className="text-gray-700 font-medium">Caso:</span> {value.case ?? 'todavía ninguno'}{value.case && (value.told ? ' · condiciones ya dichas' : '')}</p>
          {value.known.length > 0 && <p><span className="text-gray-700 font-medium">Sabe ya:</span> {value.known.join(' · ')}</p>}
          {value.missing.length > 0 && <p><span className="text-gray-700 font-medium">Le falta preguntar:</span> {value.missing.join(' · ')}</p>}
          {value.verified && <p>Identidad verificada.</p>}
          {value.events.length > 0
            ? value.events.map((e, i) => <p key={i} className="text-amber-700">{e.text}</p>)
            : <p>De verdad solo habría enviado este mensaje.</p>}
        </div>
      )}
    </div>
  );
}

/* ── Elegir con quién se prueba ───────────────────────────── */

function PersonaPicker({ value, onChange, channel, onChannel }: { value: Persona | null; onChange: (p: Persona | null) => void; channel: Channel; onChannel: (c: Channel) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const { data, isFetching } = useQuery<any>({
    queryKey: ['agent-lab-clients', q], enabled: open && q.trim().length >= 2,
    queryFn: () => api.get('/clients', { params: { search: q.trim(), limit: 8 } }).then(r => r.data),
  });
  const rows: any[] = data?.data ?? data?.items ?? [];
  return (
    <div className="relative text-xs">
      <div className="flex items-center gap-2 flex-wrap">
        <button type="button" onClick={() => setOpen(o => !o)} className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white/70 px-2.5 py-1 text-gray-700 hover:bg-white">
          <User size={12}/> {value ? `Como ${value.name}` : 'Contacto nuevo'} <ChevronDown size={12}/>
        </button>
        <label className="inline-flex items-center gap-1.5 text-gray-600 cursor-pointer">
          <input type="checkbox" checked={channel === 'web'} onChange={e => onChannel(e.target.checked ? 'web' : 'whatsapp')}/>
          Escribe por el chat de la web
        </label>
        {value && (
          <label className="inline-flex items-center gap-1.5 text-gray-600 cursor-pointer">
            <input type="checkbox" checked={value.verified} onChange={e => onChange({ ...value, verified: e.target.checked })}/>
            <ShieldCheck size={12}/> Con la identidad ya verificada
          </label>
        )}
      </div>
      {open && (
        <div className="absolute left-0 top-full mt-1 z-10 w-72 rounded-xl border border-gray-200 bg-white shadow-lg p-2 space-y-1">
          <button type="button" className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-gray-50" onClick={() => { onChange(null); setOpen(false); }}>
            Contacto nuevo (alguien que escribe por primera vez)
          </button>
          <div className="relative">
            <Search size={12} className="absolute left-2 top-2.5 text-gray-400"/>
            <input autoFocus className="input w-full text-xs" style={{ paddingLeft: 26 }} placeholder="Buscar un cliente…" value={q} onChange={e => setQ(e.target.value)}/>
          </div>
          {isFetching && <p className="px-2 py-1 text-gray-400">Buscando…</p>}
          {rows.map(c => (
            <button key={c.id} type="button" className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-gray-50 truncate"
              onClick={() => { onChange({ id: c.id, name: c.name || c.company || 'cliente', verified: false }); setOpen(false); }}>
              {c.name || c.company}{c.company && c.name ? ` · ${c.company}` : ''}
            </button>
          ))}
          {!isFetching && q.trim().length >= 2 && rows.length === 0 && <p className="px-2 py-1 text-gray-400">Ningún cliente con ese nombre.</p>}
        </div>
      )}
    </div>
  );
}

/* ── Ventana de prueba ────────────────────────────────────── */

function LabWindow({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [items, setItems] = useState<Item[]>([]);
  const [mode, setMode] = useState<'client' | 'admin'>('client');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [persona, setPersona] = useState<Persona | null>(null);
  const [context, setContext] = useState('');
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const contact = useRef<Record<string, any>>({});
  const verified = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }); }, [items, busy]);

  const push = (...more: Omit<Item, 'id'>[]) => setItems(list => [...list, ...more.map(m => ({ ...m, id: seq++ }))]);
  const patch = (id: number, p: Partial<Item>) => setItems(list => list.map(i => (i.id === id ? { ...i, ...p } : i)));
  const refresh = () => { ['business', 'agent-lab-notes', 'agent-lab-changes'].forEach(k => qc.invalidateQueries({ queryKey: [k] })); };

  const history = (list: Item[]) => {
    const out: { from: 'client' | 'agent'; text: string }[] = [];
    const lastDivider = list.map(i => i.who).lastIndexOf('divider');
    for (const i of list.slice(lastDivider + 1)) if (i.who === 'client' || i.who === 'agent') out.push({ from: i.who, text: i.text });
    return out;
  };

  /** Un mensaje de cliente: lo contesta el agente real en modo ensayo. Devuelve lo que hay que añadir a la lista. */
  const turn = async (msg: string, prior: { from: 'client' | 'agent'; text: string }[]) => {
    const { data } = await api.post('/agent-lab/try', {
      messages: prior, text: msg, contact_data: contact.current,
      client_id: persona?.id, channel, verified: !!persona && (persona.verified || verified.current),
    });
    contact.current = data.contact_data ?? {};
    verified.current = !!data.insight?.verified;
    const replies: string[] = data.replies ?? [];
    return replies.map((r, i) => ({ who: 'agent' as const, text: r, insight: i === replies.length - 1 ? data.insight : undefined }));
  };

  const sendClient = async (msg: string) => {
    const prior = history(items);
    push({ who: 'client', text: msg });
    push(...await turn(msg, prior));
  };

  const applyProposal = async (item: Item) => {
    const { data } = await api.post('/agent-lab/apply', { id: item.proposal!.id });
    patch(item.id, { state: 'saved', changeId: data.change_id });
    refresh();
  };

  const sendAdmin = async (msg: string) => {
    const pending = [...items].reverse().find(i => i.proposal && i.state === 'pending');
    push({ who: 'admin', text: msg });
    if (pending && SAVE_WORDS.test(msg)) {
      await applyProposal(pending);
      push({ who: 'config', text: 'Guardado. Vale desde el siguiente mensaje que reciba el agente.' });
      return;
    }
    const thread = items.filter(i => i.who === 'admin' || i.who === 'config').slice(-8)
      .map(i => ({ from: i.who === 'admin' ? 'admin' as const : 'agent' as const, text: i.text }));
    const talk = history(items).slice(-12).map(m => `${m.from === 'client' ? 'Cliente' : 'Agente'}: ${m.text}`).join('\n');
    const { data } = await api.post('/agent-lab/instruct', {
      text: msg, history: thread,
      context: [context && `Respuesta del agente que quiere corregir: «${context}»`, talk && `Conversación de prueba:\n${talk}`].filter(Boolean).join('\n\n'),
    });
    setContext('');
    push({ who: 'config', text: data.reply, proposal: data.proposal ?? undefined, state: data.proposal ? 'pending' : undefined });
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  const submit = () => {
    const msg = text.trim();
    if (!msg || busy) return;
    setText('');
    run(() => (mode === 'client' ? sendClient(msg) : sendAdmin(msg)));
  };

  const restart = () => { setItems([]); contact.current = {}; verified.current = false; setContext(''); setError(''); };

  const replay = () => run(async () => {
    const msgs = history(items).filter(m => m.from === 'client').map(m => m.text);
    if (!msgs.length) return;
    contact.current = {}; verified.current = false;
    push({ who: 'divider', text: 'Misma conversación, con el cambio guardado' });
    const prior: { from: 'client' | 'agent'; text: string }[] = [];
    for (const m of msgs) {
      push({ who: 'client', text: m });
      const out = await turn(m, [...prior]);
      push(...out);
      prior.push({ from: 'client', text: m }, ...out.map(o => ({ from: 'agent' as const, text: o.text })));
    }
  });

  const undo = (item: Item) => run(async () => {
    await api.post('/agent-lab/undo', { id: item.changeId });
    patch(item.id, { state: 'undone' });
    refresh();
  });

  const hasClientTalk = items.some(i => i.who === 'client');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/40" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl flex flex-col" style={{ height: 'min(88vh, 760px)' }}>
        <div className="flex items-start gap-3 p-4 border-b border-gray-100">
          <FlaskConical size={18} className="mt-0.5 text-[var(--primary)]"/>
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-semibold text-gray-900">Probar al agente</h3>
            <p className="text-xs text-gray-500">Es un ensayo: no se envía ningún mensaje ni correo, no se reserva nada y no queda guardado en Chats.</p>
          </div>
          <button type="button" onClick={restart} className="btn-ghost text-xs inline-flex items-center gap-1" disabled={busy || items.length === 0}><RotateCcw size={13}/> Empezar de nuevo</button>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar"><X size={18}/></button>
        </div>

        <div className="px-4 py-2 border-b border-gray-100">
          <PersonaPicker value={persona} onChange={p => { setPersona(p); restart(); }} channel={channel} onChannel={c => { setChannel(c); restart(); }}/>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {items.length === 0 && (
            <div className="text-sm text-gray-500 space-y-2 max-w-md mx-auto mt-6">
              <p><span className="font-medium text-gray-700">Hablo como cliente:</span> escribe lo que escribiría una persona por WhatsApp y mira qué contesta el agente y qué habría hecho.</p>
              <p><span className="font-medium text-gray-700">Le doy una indicación:</span> dile con tus palabras qué debe cambiar («en la demo pregunta también cuántos empleados son», «no ofrezcas descuentos»). Te enseña el cambio y tú decides si se guarda.</p>
            </div>
          )}
          {items.map(i => {
            if (i.who === 'divider') return <div key={i.id} className="flex items-center gap-3 text-[11px] text-gray-400 py-1"><span className="flex-1 border-t border-gray-200"/>{i.text}<span className="flex-1 border-t border-gray-200"/></div>;
            if (i.who === 'client') return <div key={i.id} className="flex justify-end"><div className="max-w-[80%] rounded-2xl rounded-br-md px-3 py-2 text-sm text-white whitespace-pre-wrap" style={{ background: 'var(--primary)' }}>{i.text}</div></div>;
            if (i.who === 'agent') return (
              <div key={i.id} className="max-w-[85%]">
                <div className="rounded-2xl rounded-bl-md px-3 py-2 text-sm text-gray-800 bg-gray-100 whitespace-pre-wrap break-words">{i.text}</div>
                <div className="flex items-start gap-3 flex-wrap">
                  {i.insight && <InsightLine value={i.insight}/>}
                  <button type="button" className="mt-1 text-xs text-gray-500 hover:text-gray-700 inline-flex items-center gap-1"
                    onClick={() => { setMode('admin'); setContext(i.text); }}>
                    <PencilLine size={12}/> Corregir esta respuesta
                  </button>
                </div>
              </div>
            );
            if (i.who === 'admin') return <div key={i.id} className="flex justify-end"><div className="max-w-[80%] rounded-2xl rounded-br-md px-3 py-2 text-sm text-amber-900 bg-amber-100 border border-amber-200 whitespace-pre-wrap"><span className="block text-[10px] uppercase tracking-wide text-amber-700">Indicación</span>{i.text}</div></div>;
            return (
              <div key={i.id} className="max-w-[90%] rounded-2xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-sm text-gray-800">
                <p className="whitespace-pre-wrap">{i.text}</p>
                {i.proposal && (
                  <div className="mt-2 space-y-2">
                    <p className="text-xs text-gray-500">Se guarda en: <span className="text-gray-700 font-medium">{i.proposal.where}</span></p>
                    <div className="grid sm:grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg border border-gray-200 bg-white/70 p-2"><p className="font-medium text-gray-500 mb-1">Antes</p><p className="whitespace-pre-wrap text-gray-600 break-words">{i.proposal.before}</p></div>
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-2"><p className="font-medium text-emerald-700 mb-1">Después</p><p className="whitespace-pre-wrap text-gray-800 break-words">{i.proposal.after}</p></div>
                    </div>
                    {i.state === 'pending' && (
                      <div className="flex gap-2">
                        <button type="button" disabled={busy} className="btn-primary text-xs inline-flex items-center gap-1" onClick={() => run(() => applyProposal(i))}><Save size={13}/> Guardar</button>
                        <button type="button" disabled={busy} className="btn-ghost text-xs" onClick={() => patch(i.id, { state: 'discarded' })}>Descartar</button>
                      </div>
                    )}
                    {i.state === 'saved' && (
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs text-emerald-700 font-medium">Guardado</span>
                        {hasClientTalk && <button type="button" disabled={busy} className="btn-ghost text-xs inline-flex items-center gap-1" onClick={replay}><Repeat size={13}/> Repetir la conversación</button>}
                        <button type="button" disabled={busy} className="btn-ghost text-xs inline-flex items-center gap-1" onClick={() => undo(i)}><Undo2 size={13}/> Deshacer</button>
                      </div>
                    )}
                    {i.state === 'discarded' && <p className="text-xs text-gray-500">Descartado: no se ha guardado nada.</p>}
                    {i.state === 'undone' && <p className="text-xs text-gray-500">Deshecho: ha quedado como estaba.</p>}
                  </div>
                )}
              </div>
            );
          })}
          {busy && <div className="flex items-center gap-2 text-xs text-gray-400"><Loader2 size={14} className="animate-spin"/> {mode === 'client' ? 'El agente está contestando…' : 'Preparando el cambio…'}</div>}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div ref={bottom}/>
        </div>

        <div className="p-3 border-t border-gray-100 space-y-2">
          <div className="inline-flex rounded-full border border-gray-200 bg-white/70 p-0.5 text-xs">
            {([['client', 'Hablo como cliente'], ['admin', 'Le doy una indicación']] as const).map(([k, label]) => (
              <button key={k} type="button" onClick={() => { setMode(k); if (k === 'client') setContext(''); }}
                className={`px-3 py-1 rounded-full ${mode === k ? (k === 'admin' ? 'bg-amber-100 text-amber-900' : 'text-white') : 'text-gray-600'}`}
                style={mode === k && k === 'client' ? { background: 'var(--primary)' } : undefined}>{label}</button>
            ))}
          </div>
          {mode === 'admin' && context && (
            <p className="text-xs text-gray-500 flex items-start gap-1">
              <span className="flex-1 line-clamp-2">Vas a corregir: «{context}»</span>
              <button type="button" onClick={() => setContext('')} aria-label="Quitar"><X size={12}/></button>
            </p>
          )}
          <div className="flex items-end gap-2">
            <textarea className="input flex-1 text-sm resize-none" rows={2} maxLength={1500} value={text}
              placeholder={mode === 'client' ? 'Escribe como lo haría un cliente…' : 'Dile qué debe cambiar, con tus palabras…'}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }}/>
            <button type="button" className="btn-primary inline-flex items-center gap-1" disabled={busy || !text.trim()} onClick={submit}><Send size={15}/> Enviar</button>
          </div>
          {mode === 'admin' && <p className="text-[11px] text-gray-400">Nada se guarda hasta que pulses «Guardar» o escribas «guárdalo». Las protecciones del agente no se pueden cambiar desde aquí.</p>}
        </div>
      </div>
    </div>
  );
}

/* ── Bloque de Configuración → Agente IA ──────────────────── */

export default function AgentLabSection() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const { data, isLoading, isError } = useQuery<{ notes: Note[]; max: number }>({
    queryKey: ['agent-lab-notes'], queryFn: () => api.get('/agent-lab/notes').then(r => r.data), retry: false,
  });
  const { data: log } = useQuery<{ changes: { id: string; at: string; by: string; summary: string; undone_at: string | null }[] }>({
    queryKey: ['agent-lab-changes'], queryFn: () => api.get('/agent-lab/changes').then(r => r.data), retry: false, enabled: !isError,
  });

  if (isError) return null; // No es administrador: el servidor responde 403 y no se pinta nada.

  const notes = data?.notes ?? [];
  const save = async (next: Note[]) => {
    setError('');
    try { await api.put('/agent-lab/notes', { notes: next }); qc.invalidateQueries({ queryKey: ['agent-lab-notes'] }); }
    catch (e) { setError(errorText(e)); }
  };
  const remove = async (n: Note) => {
    if (await ask(`Se borrará la indicación «${n.text}» y el agente dejará de seguirla.`, 'Borrar', true)) save(notes.filter(x => x.id !== n.id));
  };
  const changes = (log?.changes ?? []).slice(0, 5);

  return (
    <div className="card p-5 mb-6">
      <div className="flex items-start gap-3 flex-wrap">
        <FlaskConical size={18} className="mt-0.5 text-[var(--primary)]"/>
        <div className="flex-1 min-w-[220px]">
          <h3 className="text-base font-semibold text-gray-900">Probar y enseñar al agente</h3>
          <p className="text-sm text-gray-500 mt-0.5">Habla con el agente como si fueras un cliente para ver qué hace en cada caso, y dile con tus palabras lo que debe cambiar. No se envía nada a nadie.</p>
        </div>
        <button type="button" className="btn-primary inline-flex items-center gap-1.5" onClick={() => setOpen(true)}><FlaskConical size={15}/> Probar al agente</button>
      </div>

      <div className="mt-5">
        <h4 className="text-sm font-medium text-gray-800">Indicaciones del administrador</h4>
        <p className="text-xs text-gray-500">Normas que le has dado al agente desde la ventana de prueba. Puedes apagarlas o borrarlas; las protecciones mandan siempre sobre ellas.</p>
        {isLoading && <p className="text-sm text-gray-400 mt-2 inline-flex items-center gap-2"><Loader2 size={14} className="animate-spin"/> Cargando…</p>}
        {!isLoading && notes.length === 0 && <p className="text-sm text-gray-400 mt-2">Todavía no hay ninguna. Pulsa «Probar al agente» y elige «Le doy una indicación».</p>}
        <div className="mt-2 space-y-1.5">
          {notes.map(n => (
            <div key={n.id} className="flex items-start gap-3 rounded-xl border border-gray-100 bg-white/60 px-3 py-2">
              <p className={`flex-1 text-sm ${n.active ? 'text-gray-800' : 'text-gray-400 line-through'}`}>{n.text}
                <span className="block text-[11px] text-gray-400 no-underline">{new Date(n.at).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
              </p>
              <label className="flex items-center gap-1.5 text-xs text-gray-600 mt-0.5 shrink-0 cursor-pointer">
                <input type="checkbox" checked={n.active} onChange={e => save(notes.map(x => (x.id === n.id ? { ...x, active: e.target.checked } : x)))}/> Activa
              </label>
              <button type="button" className="text-gray-400 hover:text-red-600 mt-0.5" aria-label="Borrar" onClick={() => remove(n)}><Trash2 size={15}/></button>
            </div>
          ))}
        </div>
        {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
      </div>

      {changes.length > 0 && (
        <div className="mt-5">
          <h4 className="text-sm font-medium text-gray-800">Últimos cambios guardados</h4>
          <ul className="mt-1 space-y-1 text-xs text-gray-500">
            {changes.map(c => (
              <li key={c.id} className={c.undone_at ? 'line-through text-gray-400' : ''}>
                {new Date(c.at).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {c.summary}{c.undone_at ? ' (deshecho)' : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      {open && <LabWindow onClose={() => setOpen(false)}/>}
    </div>
  );
}
