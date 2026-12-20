import { useContext, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { Sparkles, Send, Loader2, RotateCcw, Users, Mail, CheckCircle2, AlertTriangle, ArrowRight, MessagesSquare, LineChart, PencilLine } from 'lucide-react';
import { SeqNav } from './SequenceTab';

interface Msg { role: 'user' | 'assistant'; content: string }
interface Brief { search_id?: string; product_name?: string; business_type?: string; zone?: string; search_name?: string; link?: string; link_text?: string; intro?: string; truths?: string; avoid?: string }
interface ALead { id: string; name: string; segment: string; detail: string; has_email: boolean; stage: string; in_campaign: boolean; blocked?: string }
interface Draft {
  council: { schwartz: string; handley: string; godin: string; halbert: string; guidelines: string[] };
  campaigns: { segments: string[]; name: string; subject: string; body: string }[];
  common: { wait_days: number; subject: string; body: string }[];
}
interface ResultRow { id: string; name: string; emailed: number; clicked: number; replied: number; unsubscribed: number; reply_rate: number | null; enough: boolean; missing: number }
interface Review { seq_id: string; name: string; reason: string; enough: boolean; council: Draft['council']; changes: { n: number; before: { subject: string; body: string }; after: { subject: string; body: string }; reach?: number }[] }
interface State { results?: { at: string; text: string; min_sample: number; campaigns: ResultRow[] }; review?: Review; brief?: Brief; analysis?: { search_name: string; leads: ALead[] }; draft?: Draft; saved?: { id: string; name: string; leads: number; to?: string[]; excluded?: { name: string; reason: string }[] }[] }

const STORE = 'prospecting_assistant_v1';
const HELLO: Msg = { role: 'assistant', content: 'Hola. Preparo la campaña a partir de una búsqueda: analizo la web de todos sus negocios, te cuento qué tipo de cliente hay y, con lo que me digas, escribo los correos y decido a qué negocio va cada uno. Tú solo das el visto bueno a los textos: hasta entonces no sale nada.\n\nVe a la pestaña «Búsquedas» y pulsa «Crear campaña con el asistente» en la que quieras, o dime aquí para cuál la preparo.' };
const SEG: Record<string, string> = {
  whatsapp_citas: 'A · WhatsApp como recepción', whatsapp_boton: 'B · Botón de WhatsApp sin nadie detrás', whatsapp_boton_24h: 'B urgencias · WhatsApp y urgencias 24 h',
  plataforma_reservas: 'C · La agenda es de otro', solo_telefono: 'D · Solo teléfono', chat_automatico: 'Ya tiene un chat automático (revisar a mano)', revisar: 'Sin web o no carga (revisar a mano)',
};
const CLOSED = ['cita', 'no_interesado', 'descartado'];

function load(): { messages: Msg[]; state: State } {
  try { const v = JSON.parse(localStorage.getItem(STORE) || 'null'); if (v && Array.isArray(v.messages)) return { messages: v.messages, state: v.state ?? {} }; } catch { /* guardado ilegible: se empieza de cero */ }
  return { messages: [HELLO], state: {} };
}

function Mail1({ title, when, subject, body }: { title: string; when: string; subject: string; body: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white/70 p-3">
      <p className="text-xs font-semibold text-gray-700">{title} <span className="font-normal text-gray-400">· {when}</span></p>
      <p className="text-sm font-medium text-gray-900 mt-1.5">{subject}</p>
      <p className="text-sm text-gray-700 whitespace-pre-wrap mt-1.5">{body}</p>
    </div>
  );
}

export default function AssistantTab({ search, onUsed, onPickSearch }: { search: { id: string; name: string; n: number; mode?: 'review' } | null; onUsed: () => void; onPickSearch: () => void }) {
  const nav = useContext(SeqNav);
  const first = useRef(load());
  const [messages, setMessages] = useState<Msg[]>(first.current.messages);
  const [state, setState] = useState<State>(first.current.state);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('');
  const [error, setError] = useState('');
  const [open, setOpen] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const alive = useRef(true);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { try { localStorage.setItem(STORE, JSON.stringify({ messages: messages.slice(-60), state })); } catch { /* sin sitio: no pasa nada */ } }, [messages, state]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages, busy]);

  async function send(value?: string, fresh?: State) {
    const content = (value ?? text).trim();
    if (!content || busy) return;
    const next = [...(fresh ? [] : messages), { role: 'user' as const, content }];
    setMessages(next); setText(''); setBusy(true); setError(''); setStep('Pensando…');
    try {
      const { data: started } = await api.post('/prospecting/assistant', { messages: next, state: fresh ?? state });
      for (let i = 0; i < 200 && alive.current; i++) {
        await new Promise(r => setTimeout(r, 1500));
        const { data: r } = await api.get(`/prospecting/assistant/${started.job}`);
        if (r.status === 'working') { setStep(r.step || 'Pensando…'); continue; }
        if (r.state) setState(r.state);
        if (r.status === 'error') throw new Error(r.error || 'No se ha podido responder.');
        setMessages(m => [...m, { role: 'assistant', content: r.reply }]);
        return;
      }
      if (alive.current) throw new Error('Está tardando demasiado. Vuelve a enviar el mensaje.');
    } catch (e: any) {
      const m = e?.response?.data?.message;
      setError(Array.isArray(m) ? m.join(' ') : m || e?.message || 'No se ha podido responder.');
    } finally { if (alive.current) { setBusy(false); setStep(''); } }
  }

  // Llega desde una búsqueda: conversación nueva con esa búsqueda ya elegida, y empieza analizándola.
  const started = useRef(0);
  useEffect(() => {
    if (!search || busy || started.current === search.n) return;
    started.current = search.n;
    const fresh: State = { brief: { search_id: search.id, search_name: search.name } as Brief };
    setState(fresh); setError(''); onUsed();
    send(search.mode === 'review' ? `Revisa cómo van las campañas de la búsqueda «${search.name}» y dime si hay que cambiar algún mensaje.` : `Prepárame una campaña para los negocios de la búsqueda «${search.name}».`, fresh);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  function restart() {
    if (messages.length > 1 && !window.confirm('¿Empezar una campaña nueva? Se borra esta conversación (las campañas ya lanzadas siguen en marcha).')) return;
    setMessages([HELLO]); setState({}); setError('');
  }

  const b = state.brief ?? {};
  const known = ([['Se ofrece', b.product_name], ['Búsqueda', b.search_name], ['Botón', b.link ? `${b.link_text || 'Enlace'} → ${b.link}` : ''], ['Presentación', b.intro], ['Se puede decir', b.truths], ['No decir', b.avoid]] as [string, string | undefined][]).filter(([, v]) => v);
  const groups = Object.keys(SEG).map(k => ({ key: k, leads: (state.analysis?.leads ?? []).filter(l => l.segment === k) })).filter(g => g.leads.length);
  const canWrite = (l: ALead) => l.has_email && !l.in_campaign && !l.blocked && !CLOSED.includes(l.stage);
  const d = state.draft;
  const rs = state.results, rv = state.review;

  return (
    <div className="grid lg:grid-cols-5 gap-4 items-start">
      <div className="card p-0 lg:col-span-2 flex flex-col" style={{ height: 'min(72vh, 680px)' }}>
        <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-200/70">
          <Sparkles size={16} className="text-[var(--primary)]"/>
          <p className="text-sm font-semibold text-gray-900 flex-1">Asistente de campañas</p>
          <button type="button" className="btn-ghost text-xs" onClick={restart} disabled={busy}><RotateCcw size={13}/> Empezar otra</button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <p className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap ${m.role === 'user' ? 'bg-[var(--primary)] text-white' : 'bg-white/80 border border-gray-200 text-gray-800'}`}>{m.content}</p>
            </div>
          ))}
          {busy && <p className="text-xs text-gray-500 flex items-center gap-2"><Loader2 size={13} className="animate-spin"/> {step}</p>}
          {error && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex gap-2"><AlertTriangle size={13} className="shrink-0 mt-0.5"/> {error}</p>}
          <div ref={end}/>
        </div>
        <form className="p-3 border-t border-gray-200/70 flex gap-2 items-end" onSubmit={e => { e.preventDefault(); send(); }}>
          <label htmlFor="assistant-text" className="sr-only">Mensaje para el asistente</label>
          <textarea id="assistant-text" className="input flex-1 resize-none" rows={2} maxLength={3000} value={text} placeholder="Escribe aquí…" disabled={busy}
            onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}/>
          <button type="submit" className="btn-primary" disabled={busy || !text.trim()} aria-label="Enviar"><Send size={15}/></button>
        </form>
      </div>

      <div className="lg:col-span-3 space-y-4">
        {!known.length && !groups.length && !d && !state.saved?.length && !rs && !rv && (
          <div className="card p-6 text-sm text-gray-600 space-y-2">
            <p className="font-semibold text-gray-900 flex items-center gap-2"><MessagesSquare size={16}/> Cómo funciona</p>
            <p>1. Eliges una búsqueda. Leo la web de todos sus negocios y los reparto en grupos según cómo atienden hoy.</p>
            <p>2. Te cuento qué cliente hay ahí y te pregunto lo que falta: qué ofreces, a dónde lleva el botón y qué se puede decir que sea verdad.</p>
            <p>3. Paso por el consejo de expertos y escribo los correos para ese cliente. Aquí los verás enteros para corregirlos.</p>
            <p>4. Con tu visto bueno, meto a cada negocio en su campaña y los correos empiezan a salir solos, de lunes a viernes de 9 a 19 h.</p>
            <p>5. Cuando ya estén saliendo, pulsa «Revisar resultados con el asistente» en la búsqueda: te digo cómo va cada campaña y, si hay datos suficientes, te propongo cambios en los mensajes. Nada cambia sin tu visto bueno.</p>
            <button type="button" className="btn-primary mt-1" onClick={onPickSearch}>Elegir una búsqueda <ArrowRight size={14}/></button>
          </div>
        )}

        {!!state.saved?.length && (
          <div className="card p-4 border border-emerald-200 bg-emerald-50/70 space-y-2.5">
            <p className="text-sm font-semibold text-emerald-900 flex items-center gap-2"><CheckCircle2 size={16}/> Campañas en marcha</p>
            {state.saved.map(s => (
              <div key={s.id} className="text-sm text-emerald-900">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex-1 min-w-[180px] font-medium">{s.name} <span className="font-normal text-emerald-700">· {s.leads} negocio{s.leads === 1 ? '' : 's'}</span></span>
                  <button type="button" className="btn-outline text-xs" onClick={() => nav.open(s.id)}>Abrir la campaña <ArrowRight size={13}/></button>
                </div>
                {!!s.to?.length && <p className="text-xs text-emerald-800 mt-0.5">Va a: {s.to.join(', ')}</p>}
                {!!s.excluded?.length && <p className="text-xs text-amber-800 mt-0.5">No se les escribe: {s.excluded.map(e => `${e.name} (${e.reason.toLowerCase()})`).join(', ')}</p>}
              </div>
            ))}
            <p className="text-xs text-emerald-800">Los correos salen solos de lunes a viernes de 9 a 19 h, espaciados. Cada secuencia se para sola si el negocio responde o se da de baja. Puedes pausarla o pararla en «Campañas de correo».</p>
          </div>
        )}

        {rs && (
          <div className="card p-4 space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 flex items-center gap-2"><LineChart size={13}/> Cómo van las campañas{b.search_name ? ` · ${b.search_name}` : ''}</p>
            {rs.campaigns.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-gray-400 uppercase"><th className="pb-1.5 font-semibold">Campaña</th><th className="pb-1.5 font-semibold text-right">Enviado a</th><th className="pb-1.5 font-semibold text-right">Pulsaron</th><th className="pb-1.5 font-semibold text-right">Respondieron</th><th className="pb-1.5 font-semibold text-right">Bajas</th></tr></thead>
                  <tbody>
                    {rs.campaigns.map(c => (
                      <tr key={c.id} className="border-t border-gray-100">
                        <td className="py-1.5 text-gray-800"><button type="button" className="text-left hover:underline" onClick={() => nav.open(c.id)}>{c.name}</button>{!c.enough && <span className="block text-xs text-amber-700">{c.emailed ? `faltan ${c.missing} negocios para sacar conclusiones` : 'todavía no ha salido ningún correo'}</span>}</td>
                        <td className="py-1.5 text-right text-gray-700">{c.emailed}</td>
                        <td className="py-1.5 text-right text-gray-700">{c.clicked}</td>
                        <td className="py-1.5 text-right font-medium text-gray-900">{c.replied}{c.emailed > 0 && c.reply_rate != null && <span className="font-normal text-gray-500"> · {String(c.reply_rate).replace('.', ',')} %</span>}</td>
                        <td className="py-1.5 text-right text-gray-700">{c.unsubscribed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-sm text-gray-700">{rs.text}</p>
            <p className="text-xs text-gray-500">Para comparar dos campañas hacen falta al menos {rs.min_sample} negocios con el primer correo enviado en cada una. Las aperturas no se usan: muchos programas de correo abren los mensajes sin que nadie los lea.</p>
          </div>
        )}

        {rv && (
          <>
            <div className="card p-4 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Consejo de expertos</p>
              <p className="text-xs text-gray-500">Consejo simulado: es el criterio conocido de cada autor aplicado a este cambio por la IA. No son palabras suyas.</p>
              {([['Eugene Schwartz', rv.council.schwartz], ['Ann Handley', rv.council.handley], ['Seth Godin', rv.council.godin], ['Gary Halbert (contrapunto)', rv.council.halbert]] as [string, string][]).map(([n, t]) => (
                <p key={n} className="text-sm text-gray-700"><b className="text-gray-900">{n}:</b> {t}</p>
              ))}
              <ul className="list-disc pl-5 text-sm text-gray-700 space-y-0.5">{rv.council.guidelines.map((g, i) => <li key={i}>{g}</li>)}</ul>
            </div>
            <div className="card p-4 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 flex items-center gap-2"><PencilLine size={13}/> Cambio propuesto · pendiente de tu visto bueno</p>
              <p className="text-sm text-gray-900 font-medium">{rv.name}</p>
              <p className="text-sm text-gray-700"><b className="text-gray-900">Por qué:</b> {rv.reason}</p>
              {!rv.enough && <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex gap-2"><AlertTriangle size={13} className="shrink-0 mt-0.5"/> Todavía no hay datos suficientes en esta campaña: este cambio es por criterio, no porque los resultados lo demuestren.</p>}
              {rv.changes.map(c => (
                <div key={c.n} className="space-y-2">
                  <p className="text-xs text-gray-600"><b className="text-gray-800">Correo {c.n}</b> · {c.reach ? `lo recibirán con el texto nuevo ${c.reach} negocio${c.reach === 1 ? '' : 's'}` : 'ya les ha salido a todos: el texto nuevo solo lo recibirán los negocios que entren después en esta campaña'}</p>
                  <div className="grid sm:grid-cols-2 gap-2">
                    <Mail1 title="Ahora" when="texto actual" subject={c.before.subject} body={c.before.body}/>
                    <Mail1 title="Propuesto" when="texto nuevo" subject={c.after.subject} body={c.after.body}/>
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button type="button" className="btn-primary" disabled={busy} onClick={() => send('Sí, visto bueno a los cambios')}><CheckCircle2 size={15}/> Dar el visto bueno y aplicar</button>
                <p className="text-xs text-gray-500">Lo ya enviado no cambia. Para pedir otro texto, díselo al asistente.</p>
              </div>
            </div>
          </>
        )}

        {!!known.length && (
          <div className="card p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">Lo que ya sé</p>
            <dl className="grid sm:grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              {known.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-gray-500">{k}</dt><dd className="text-gray-800 break-words">{v}</dd></div>)}
            </dl>
          </div>
        )}

        {!!groups.length && (
          <div className="card p-4 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 flex items-center gap-2"><Users size={13}/> Negocios por cómo atienden hoy · {state.analysis?.search_name}</p>
            {groups.map(g => (
              <div key={g.key}>
                <p className="text-sm font-medium text-gray-900">{SEG[g.key]} <span className="font-normal text-gray-500">· {g.leads.length} · se puede escribir a {g.leads.filter(canWrite).length}</span></p>
                <ul className="mt-1 space-y-0.5">
                  {g.leads.map(l => (
                    <li key={l.id} className="text-xs text-gray-600">
                      <span className="text-gray-800">{l.name}</span> — {l.detail}
                      {!l.has_email && <span className="text-amber-700"> · sin correo</span>}
                      {l.in_campaign && <span className="text-amber-700"> · ya está en otra campaña</span>}
                      {!!l.blocked && <span className="text-amber-700"> · {l.blocked}</span>}
                      {CLOSED.includes(l.stage) && <span className="text-amber-700"> · cerrado</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <p className="text-xs text-gray-500">Se lee la portada de cada web tal como llega: un botón que se cargue después puede no verse. Lo dudoso, mejor mirarlo a mano.</p>
          </div>
        )}

        {d && (
          <>
            <div className="card p-4 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Consejo de expertos</p>
              <p className="text-xs text-gray-500">Consejo simulado: es el criterio conocido de cada autor aplicado a esta campaña por la IA. No son palabras suyas.</p>
              {([['Eugene Schwartz', d.council.schwartz], ['Ann Handley', d.council.handley], ['Seth Godin', d.council.godin], ['Gary Halbert (contrapunto)', d.council.halbert]] as [string, string][]).map(([n, t]) => (
                <p key={n} className="text-sm text-gray-700"><b className="text-gray-900">{n}:</b> {t}</p>
              ))}
              <ul className="list-disc pl-5 text-sm text-gray-700 space-y-0.5">{d.council.guidelines.map((g, i) => <li key={i}>{g}</li>)}</ul>
            </div>

            <div className="card p-4 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 flex items-center gap-2"><Mail size={13}/> Borrador · pendiente de tu visto bueno</p>
              <div className="flex flex-wrap gap-2">
                {d.campaigns.map((c, i) => <button key={i} type="button" className={i === Math.min(open, d.campaigns.length - 1) ? 'btn-primary text-xs' : 'btn-outline text-xs'} onClick={() => setOpen(i)}>{c.name}</button>)}
              </div>
              {(() => {
                const c = d.campaigns[Math.min(open, d.campaigns.length - 1)];
                const to = (state.analysis?.leads ?? []).filter(l => c.segments.includes(l.segment) && canWrite(l)); const n = to.length;
                return (
                  <div className="space-y-2">
                    <p className="text-xs text-gray-600"><b className="text-gray-800">Se envía a {n} negocio{n === 1 ? '' : 's'}</b> ({c.segments.map(s => SEG[s] ?? s).join(' + ')}): {to.map(l => l.name).join(', ')}. La firma y el pie de baja los añade el programa.</p>
                    <Mail1 title="Correo 1" when="al entrar en la campaña" subject={c.subject} body={c.body}/>
                    {d.common.map((m, i) => <Mail1 key={i} title={`Correo ${i + 2}`} when={`${m.wait_days} día${m.wait_days === 1 ? '' : 's'} después · igual en todas`} subject={m.subject} body={m.body}/>)}
                  </div>
                );
              })()}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button type="button" className="btn-primary" disabled={busy} onClick={() => send('Sí, visto bueno')}><CheckCircle2 size={15}/> Dar el visto bueno y lanzar</button>
                <p className="text-xs text-gray-500">Al darlo, los correos empiezan a salir solos (lunes a viernes, 9 a 19 h) a los {d.campaigns.reduce((t, c) => t + (state.analysis?.leads ?? []).filter(l => c.segments.includes(l.segment) && canWrite(l)).length, 0)} negocios repartidos arriba. Para cambiar un texto, díselo al asistente.</p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
