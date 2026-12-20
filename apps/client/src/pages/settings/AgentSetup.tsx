import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { ask } from '@/lib/confirm';
import { AlertTriangle, ArrowRight, Bot, CalendarClock, Check, CheckCircle2, Circle, Globe, HelpCircle, Loader2, Package, PencilLine, Phone, RotateCcw, Send, Sparkles, Undo2 } from 'lucide-react';

interface Msg { role: 'user' | 'assistant'; content: string }
interface Topic { key: string; title: string; required: boolean }
interface Proposal {
  signer_name: string; signer_role: string; business_type: string; objectives: string[]; no_teach: string;
  products: { id: string; name: string; what: string; who: string; next: string }[];
  call_cases: { key: string; label: string; when: string; active: boolean; know: string[]; questions: string[]; tell: string }[];
  phone_call: { enabled: boolean; topics: string }; business_text: string; faqs: { q: string; a: string }[]; notes: string[]; shown?: boolean;
}
interface State { facts?: Record<string, string>; web?: { url: string; text: string }; proposal?: Proposal; saved?: { at: string; products: number; cases: number } }
export interface SetupStatus { completed: boolean; ai: boolean; topics: Topic[]; undo: string | null }

const STORE = 'agent_setup_v1';
const HELLO: Msg = { role: 'assistant', content: 'Hola. Voy a preparar el agente de WhatsApp para tu negocio. Te hago unas preguntas, de una en una, te enseño cómo quedaría y solo se guarda cuando me digas que sí.\n\n¿A qué se dedica tu negocio? Si tienes página web, pásamela y la leo para preguntarte menos.' };
const AGAIN: Msg = { role: 'assistant', content: 'Hola. Ya tengo la configuración actual del agente delante. ¿Qué quieres cambiar o añadir? También puedo repasarla entera contigo.' };
const OBJ: Record<string, string> = { qualify: 'Entender qué necesita y apuntar sus datos', sell: 'Llevarle a contratar o comprar', book: 'Dar cita', follow_up: 'Volver a escribir a quien no contesta' };
const KNOW: Record<string, string> = { business: 'su empresa', need: 'qué necesita', tools: 'cómo lo hace hoy', volume: 'cuántos son o qué volumen', urgency: 'para cuándo', budget: 'presupuesto' };

export const setupStatusQuery = { queryKey: ['agent-setup'], queryFn: () => api.get('/agent-setup/status').then(r => r.data as SetupStatus), retry: false } as const;

function load(hello: Msg): { messages: Msg[]; state: State } {
  try { const v = JSON.parse(localStorage.getItem(STORE) || 'null'); if (v && Array.isArray(v.messages) && v.messages.length > 1) return { messages: v.messages, state: v.state ?? {} }; } catch { /* guardado ilegible: se empieza de cero */ }
  return { messages: [hello], state: {} };
}
const errorText = (e: any) => { const m = e?.response?.data?.message; return Array.isArray(m) ? m.join(' ') : m || e?.message || 'No se ha podido responder.'; };

function Block({ title, Icon, children }: { title: string; Icon: typeof Bot; children: React.ReactNode }) {
  return <div className="border-t border-gray-100 pt-3"><p className="text-xs font-semibold text-gray-500 flex items-center gap-1.5 mb-1.5"><Icon size={13}/> {title}</p>{children}</div>;
}

/** Entrevista de puesta en marcha: conversación a la izquierda; lo que ya se sabe y la propuesta, a la derecha. */
export default function AgentSetup({ status, onManual, onSaved, onClose }: { status: SetupStatus; onManual: () => void; onSaved: () => void; onClose?: () => void }) {
  const qc = useQueryClient();
  const hello = status.completed ? AGAIN : HELLO;
  const first = useRef(load(hello));
  const [messages, setMessages] = useState<Msg[]>(first.current.messages);
  const [state, setState] = useState<State>(first.current.state);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('');
  const [error, setError] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const alive = useRef(true);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { try { localStorage.setItem(STORE, JSON.stringify({ messages: messages.slice(-60), state })); } catch { /* sin sitio: no pasa nada */ } }, [messages, state]);
  // Solo se mueve la conversación, no la página entera.
  useEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; }, [messages, busy]);

  function refresh() { ['business', 'agent-products', 'agent-rules', 'agent-lab-notes', 'agent-setup', 'ai-knowledge-docs'].forEach(k => qc.invalidateQueries({ queryKey: [k] })); onSaved(); }

  async function send(value?: string) {
    const content = (value ?? text).trim();
    if (!content || busy) return;
    const before = state.saved?.at;
    const next = [...messages, { role: 'user' as const, content }];
    setMessages(next); setText(''); setBusy(true); setError(''); setStep('Pensando…');
    try {
      const { data: job } = await api.post('/agent-setup', { messages: next, state });
      for (let i = 0; i < 200 && alive.current; i++) {
        await new Promise(r => setTimeout(r, 1200));
        const { data: r } = await api.get(`/agent-setup/${job.job}`);
        if (r.status === 'working') { setStep(r.step || 'Pensando…'); continue; }
        if (r.state) { setState({ ...r.state, saved: r.state.saved ?? state.saved }); if (r.state.saved && r.state.saved.at !== before) refresh(); }
        if (r.status === 'error') throw new Error(r.error || 'No se ha podido responder.');
        setMessages(m => [...m, { role: 'assistant', content: r.reply }]);
        return;
      }
      if (alive.current) throw new Error('Está tardando demasiado. Vuelve a enviar el mensaje.');
    } catch (e: any) { if (alive.current) setError(errorText(e)); }
    finally { if (alive.current) { setBusy(false); setStep(''); } }
  }

  async function restart() {
    if (messages.length > 1 && !(await ask('¿Empezar de nuevo? Se borra esta conversación. Lo que ya esté guardado no cambia.', 'Empezar de nuevo'))) return;
    setMessages([hello]); setState({}); setError('');
  }
  async function undo() {
    if (!(await ask('¿Dejar el agente como estaba antes de esta puesta en marcha? También se pierden los productos, citas e indicaciones que hayas cambiado después.', 'Dejarlo como estaba', true))) return;
    try { await api.post('/agent-setup/undo'); setState(s => ({ ...s, saved: undefined })); refresh(); }
    catch (e: any) { setError(errorText(e)); }
  }
  function finish() { try { localStorage.removeItem(STORE); } catch { /* nada */ } onClose?.(); }

  const p = state.proposal;
  const facts = state.facts ?? {};
  const required = status.topics.filter(t => t.required);
  const done = required.filter(t => facts[t.key]).length;

  return (
    <div className="space-y-4">
      <div className="card p-5 flex items-start gap-3 flex-wrap">
        <div className="w-9 h-9 rounded-xl bg-[var(--primary-light)] flex items-center justify-center shrink-0"><Sparkles size={16} className="text-[var(--primary)]"/></div>
        <div className="flex-1 min-w-[220px]">
          <h3 className="font-semibold text-gray-900">{status.completed ? 'Cambiar cómo trabaja tu agente' : 'Pon en marcha tu agente'}</h3>
          <p className="text-sm text-gray-500 mt-0.5">Cuéntale cómo es tu negocio y él prepara lo demás: qué ofrece, qué pregunta, cuándo da cita y qué no debe decir.</p>
        </div>
        <button type="button" className="btn-ghost text-sm" onClick={onManual}><PencilLine size={13}/> Prefiero rellenarlo a mano</button>
        {onClose && <button type="button" className="btn-ghost text-sm" onClick={onClose}>Volver</button>}
      </div>

      {!status.ai && (
        <div className="card p-4 border border-amber-200 bg-amber-50/80 text-sm text-amber-900 flex gap-2 items-start">
          <AlertTriangle size={16} className="shrink-0 mt-0.5"/>
          <p>Antes hace falta la clave de Claude o la de OpenAI: sin ninguna, ni esta entrevista ni el agente pueden contestar. Se pone en <Link className="underline font-medium" to="/settings?tab=integrations" reloadDocument>Configuración → Integraciones</Link>.</p>
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <div className="card p-0 flex flex-col" style={{ height: 'min(70vh, 640px)' }}>
          <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-200/70">
            <Bot size={16} className="text-[var(--primary)]"/>
            <p className="text-sm font-semibold text-gray-900 flex-1">Puesta en marcha</p>
            <button type="button" className="btn-ghost text-xs" onClick={restart} disabled={busy}><RotateCcw size={13}/> Empezar de nuevo</button>
          </div>
          <div ref={list} className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5" aria-live="polite">
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <p className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap break-words ${m.role === 'user' ? 'bg-[var(--primary)] text-white' : 'bg-white/80 border border-gray-200 text-gray-800'}`}>{m.content}</p>
              </div>
            ))}
            {busy && <p className="text-xs text-gray-500 flex items-center gap-2"><Loader2 size={13} className="animate-spin"/> {step}</p>}
            {error && <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex gap-2"><AlertTriangle size={13} className="shrink-0 mt-0.5"/> {error}</p>}
          </div>
          <form className="p-3 border-t border-gray-200/70 flex gap-2 items-end" onSubmit={e => { e.preventDefault(); send(); }}>
            <label htmlFor="setup-text" className="sr-only">Tu respuesta</label>
            <textarea id="setup-text" className="input flex-1 resize-none" rows={2} maxLength={6000} value={text} placeholder="Escribe aquí…" disabled={busy || !status.ai}
              onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}/>
            <button type="submit" className="btn-primary" disabled={busy || !text.trim() || !status.ai} aria-label="Enviar"><Send size={15}/></button>
          </form>
        </div>

        <div className="space-y-4">
          {state.saved && (
            <div className="card p-4 border border-emerald-200 bg-emerald-50/70 space-y-2">
              <p className="text-sm font-semibold text-emerald-900 flex items-center gap-2"><CheckCircle2 size={16}/> Tu agente ya trabaja así</p>
              <p className="text-sm text-emerald-900">Vale desde el siguiente mensaje. Pruébalo con «Probar al agente», un poco más abajo: escribe como si fueras un cliente. Todo se puede retocar a mano en esta misma página.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-primary text-sm" onClick={finish}><Check size={14}/> Terminar</button>
                {status.undo && <button type="button" className="btn-ghost text-sm" onClick={undo} disabled={busy}><Undo2 size={13}/> Dejarlo como estaba</button>}
              </div>
            </div>
          )}

          {p && (
            <div className="card p-4 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{state.saved ? 'Configuración guardada' : 'Propuesta · pendiente de tu visto bueno'}</p>
              <div className="text-sm text-gray-800 space-y-0.5">
                <p><b className="text-gray-900">Habla en nombre de:</b> {p.signer_name || 'la empresa'}{p.signer_role && `, ${p.signer_role}`}</p>
                <p><b className="text-gray-900">Qué consigue:</b> {p.objectives.map(o => OBJ[o] ?? o).join(' · ')}</p>
                <p><b className="text-gray-900">No explica gratis:</b> {p.no_teach}</p>
              </div>
              <Block title="Qué ofrece" Icon={Package}>
                <ul className="space-y-1.5">{p.products.map((x, i) => <li key={x.id || i} className="text-sm text-gray-700"><b className="text-gray-900">{x.name}.</b> {x.what} <span className="text-gray-500">Para: {x.who}{x.next && ` · Siguiente paso: ${x.next}`}</span></li>)}</ul>
              </Block>
              <Block title="Cuándo da cita" Icon={CalendarClock}>
                {p.call_cases.filter(c => c.active).length === 0 ? <p className="text-sm text-gray-700">No da citas.</p> : (
                  <ul className="space-y-1.5">{p.call_cases.filter(c => c.active).map(c => (
                    <li key={c.key} className="text-sm text-gray-700"><b className="text-gray-900">{c.label}.</b> {c.when}. <span className="text-gray-500">Antes pregunta: {[...c.know.map(k => KNOW[k] ?? k), ...c.questions].join(', ') || 'nada más que nombre y correo'}.{c.tell && ` Avisa: ${c.tell}`}</span></li>
                  ))}</ul>
                )}
              </Block>
              <Block title="Llamada por teléfono" Icon={Phone}><p className="text-sm text-gray-700">{p.phone_call.enabled ? `La ofrece para concretar ${p.phone_call.topics}.` : 'No la ofrece.'}</p></Block>
              {p.notes.length > 0 && <Block title="Normas propias" Icon={PencilLine}><ul className="list-disc pl-5 text-sm text-gray-700">{p.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></Block>}
              {p.faqs.length > 0 && <Block title="Preguntas frecuentes" Icon={HelpCircle}><ul className="space-y-1">{p.faqs.map((f, i) => <li key={i} className="text-sm text-gray-700"><b className="text-gray-900">{f.q}</b> {f.a}</li>)}</ul></Block>}
              <Block title="Lo que sabe de tu negocio" Icon={Bot}><p className="text-sm text-gray-700 whitespace-pre-wrap">{p.business_text}</p></Block>
              {!state.saved && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button type="button" className="btn-primary" disabled={busy || !p.shown} onClick={() => send('Sí, guárdala')}><CheckCircle2 size={15}/> Guardar y activar</button>
                  <p className="text-xs text-gray-500">¿Algo no encaja? Díselo en la conversación y lo corrige.</p>
                </div>
              )}
            </div>
          )}

          <div className="card p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">Lo que necesita saber{!p && ` · ${done} de ${required.length}`}</p>
            <ul className="space-y-1.5">
              {status.topics.map(t => (
                <li key={t.key} className="flex gap-2 text-sm">
                  {facts[t.key] ? <CheckCircle2 size={15} className="text-emerald-600 shrink-0 mt-0.5"/> : <Circle size={15} className="text-gray-300 shrink-0 mt-0.5"/>}
                  <span className="min-w-0"><span className="text-gray-900">{t.title}</span>{!t.required && !facts[t.key] && <span className="text-gray-400"> (si quieres)</span>}{facts[t.key] && <span className="block text-xs text-gray-500 break-words">{facts[t.key]}</span>}</span>
                </li>
              ))}
            </ul>
            {state.web && <p className="text-xs text-gray-500 mt-3 flex gap-1.5 items-center break-all"><Globe size={13} className="shrink-0"/> He leído {state.web.url}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Aviso del Dashboard mientras el agente no esté configurado (solo administrador). */
export function AgentSetupCard() {
  const { data } = useQuery(setupStatusQuery);
  if (!data || data.completed) return null;
  return (
    <div className="card p-5 flex items-center gap-4 flex-wrap">
      <div className="w-10 h-10 rounded-xl bg-[var(--primary-light)] flex items-center justify-center shrink-0"><Sparkles size={18} className="text-[var(--primary)]"/></div>
      <div className="flex-1 min-w-[220px]">
        <p className="font-semibold text-gray-900">Tu agente de WhatsApp todavía no conoce tu negocio</p>
        <p className="text-sm text-gray-500 mt-0.5">Contesta unas preguntas y queda adaptado: qué ofreces, a quién y cuándo dar cita.</p>
      </div>
      <Link to="/settings?tab=agent" className="btn-primary text-sm">Ponerlo en marcha <ArrowRight size={14}/></Link>
    </div>
  );
}
