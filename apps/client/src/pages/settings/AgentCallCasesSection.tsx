import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ask } from '@/lib/confirm';
import { Loader2, Video, ChevronDown, Plus, Trash2, Save, X } from 'lucide-react';

interface CallCase {
  id: string; name: string; active: boolean; who: string;
  know: string[]; questions: string[]; tell: string; fallback: string;
}
interface Data { cases: CallCase[]; know: { key: string; title: string }[]; max_cases: number; max_questions: number }

function errorText(e: any): string {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido guardar. Inténtalo de nuevo.');
}

function CaseCard({ value, know, maxQuestions, startOpen, onChange, onRemove }: {
  value: CallCase; know: Data['know']; maxQuestions: number; startOpen: boolean;
  onChange: (c: CallCase) => void; onRemove: () => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const set = (patch: Partial<CallCase>) => onChange({ ...value, ...patch });
  const setQuestion = (i: number, text: string) => set({ questions: value.questions.map((q, j) => (j === i ? text : q)) });

  return (
    <div className="rounded-xl border border-gray-100 bg-white/60">
      <div className="flex items-start gap-3 p-3">
        <button type="button" onClick={() => setOpen(o => !o)} className="flex-1 min-w-0 flex items-start gap-3 text-left">
          <div className="mt-0.5 shrink-0 text-gray-400"><Video size={15}/></div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium text-gray-900">{value.name || 'Caso nuevo'}</span>
              {!value.active && <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500 border border-gray-200">Desactivado</span>}
            </div>
            <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">{value.who || 'Sin describir todavía.'}</p>
          </div>
          <ChevronDown size={16} className={`mt-1 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`}/>
        </button>
        <label className="flex items-center gap-1.5 text-xs text-gray-600 mt-0.5 shrink-0 cursor-pointer">
          <input type="checkbox" checked={value.active} onChange={e => set({ active: e.target.checked })}/> Activo
        </label>
      </div>

      {open && (
        <div className="px-3 pb-3 space-y-4">
          <div>
            <label className="text-xs font-medium text-gray-700">Nombre</label>
            <input className="input w-full text-sm mt-1" maxLength={80} value={value.name} placeholder="Demo de la aplicación"
              onChange={e => set({ name: e.target.value })}/>
          </div>
          <div>
            <label className="text-xs font-medium text-gray-700">A quién va dirigido</label>
            <p className="text-xs text-gray-500">Describe a quién se le puede dar esta videollamada. El agente lo usa para saber si alguien encaja.</p>
            <textarea className="input w-full text-sm mt-1" rows={2} maxLength={400} value={value.who} onChange={e => set({ who: e.target.value })}/>
          </div>
          <div>
            <label className="text-xs font-medium text-gray-700">Qué tiene que saber antes de reservar</label>
            <p className="text-xs text-gray-500">Mientras falte algo de lo marcado, el agente sigue preguntando y no reserva.</p>
            <div className="mt-1.5 grid sm:grid-cols-2 gap-x-4 gap-y-1.5">
              {know.map(k => (
                <label key={k.key} className="flex items-start gap-2 text-sm text-gray-700 cursor-pointer">
                  <input type="checkbox" className="mt-1" checked={value.know.includes(k.key)}
                    onChange={e => set({ know: e.target.checked ? [...value.know, k.key] : value.know.filter(x => x !== k.key) })}/>
                  <span>{k.title}</span>
                </label>
              ))}
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-gray-700">Preguntas propias de este caso</label>
            <p className="text-xs text-gray-500">Además de lo anterior. Escríbelas como se las haría el agente a la persona, una por línea.</p>
            <div className="space-y-1.5 mt-1.5">
              {value.questions.map((q, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input className="input flex-1 text-sm" maxLength={200} value={q} placeholder="¿Usáis ya alguna herramienta parecida?"
                    onChange={e => setQuestion(i, e.target.value)}/>
                  <button type="button" className="btn-ghost p-2" title="Quitar la pregunta"
                    onClick={() => set({ questions: value.questions.filter((_, j) => j !== i) })}><X size={14}/></button>
                </div>
              ))}
              {value.questions.length < maxQuestions && (
                <button type="button" className="btn-ghost text-sm inline-flex items-center gap-1.5" onClick={() => set({ questions: [...value.questions, ''] })}>
                  <Plus size={14}/> Añadir pregunta
                </button>
              )}
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-gray-700">Qué tiene que decirle antes de reservar</label>
            <p className="text-xs text-gray-500">Se le envía tal cual, una sola vez, justo antes de dar la cita, y se le pregunta si le encaja. Sirve para costes y condiciones. Déjalo vacío si no hace falta.</p>
            <textarea className="input w-full text-sm mt-1" rows={3} maxLength={700} value={value.tell} onChange={e => set({ tell: e.target.value })}/>
          </div>
          <div>
            <label className="text-xs font-medium text-gray-700">Si no encaja</label>
            <p className="text-xs text-gray-500">Qué hace el agente cuando lo que busca la persona no se resuelve con este caso.</p>
            <textarea className="input w-full text-sm mt-1" rows={2} maxLength={500} value={value.fallback} onChange={e => set({ fallback: e.target.value })}/>
          </div>
          <button type="button" className="btn-ghost text-sm inline-flex items-center gap-1.5 text-red-600" onClick={onRemove}>
            <Trash2 size={14}/> Quitar este caso
          </button>
        </div>
      )}
    </div>
  );
}

/** Casos en los que el agente puede dar una videollamada. El servidor solo los entrega al administrador. */
export default function AgentCallCasesSection() {
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery<Data>({
    queryKey: ['agent-call-cases'], queryFn: () => api.get('/agent-rules/call-cases').then(r => r.data), retry: false,
  });
  const [cases, setCases] = useState<CallCase[]>([]);
  const [fresh, setFresh] = useState<number | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { if (data) setCases(data.cases); }, [data]);

  const save = useMutation({
    mutationFn: () => api.put('/agent-rules/call-cases', { cases: cases.map(c => ({ ...c, questions: c.questions.filter(q => q.trim()) })) }).then(r => r.data),
    onSuccess: (d: { cases: CallCase[] }) => { qc.setQueryData(['agent-call-cases'], (old: Data | undefined) => (old ? { ...old, cases: d.cases } : old)); setError(''); setFresh(null); },
    onError: e => setError(errorText(e)),
  });

  if (isLoading) return <Loader2 className="animate-spin text-gray-300" size={22}/>;
  if (isError || !data) return null;
  const dirty = JSON.stringify(cases) !== JSON.stringify(data.cases);
  const remove = async (i: number) => {
    if (await ask(`El caso «${cases[i].name || 'sin nombre'}» se quitará de la lista y el agente dejará de dar videollamada por él cuando guardes.`, 'Quitar el caso')) {
      setCases(cs => cs.filter((_, j) => j !== i));
    }
  };
  const add = () => {
    setCases(cs => [...cs, { id: '', name: '', active: true, who: '', know: ['business', 'need'], questions: [], tell: '', fallback: '' }]);
    setFresh(cases.length);
  };

  return (
    <div className="card p-6 space-y-4">
      <div className="border-b border-gray-100 pb-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-purple-50 flex items-center justify-center shrink-0"><Video size={16} className="text-purple-600"/></div>
        <div className="flex-1">
          <h3 className="font-semibold text-gray-900">Casos de videollamada</h3>
          <p className="text-sm text-gray-500 mt-0.5">
            A quién puede dar una videollamada el agente, qué tiene que preguntar antes y qué tiene que decirle. Fuera de estos casos no reserva: te deja una nota.
            Un cambio vale desde el siguiente mensaje.
          </p>
        </div>
      </div>

      <div className="space-y-2">
        {cases.map((c, i) => (
          <CaseCard key={c.id || `nuevo-${i}`} value={c} know={data.know} maxQuestions={data.max_questions} startOpen={fresh === i}
            onChange={next => setCases(cs => cs.map((x, j) => (j === i ? next : x)))} onRemove={() => remove(i)}/>
        ))}
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-2 flex-wrap">
        {cases.length < data.max_cases && (
          <button type="button" className="btn-ghost text-sm inline-flex items-center gap-1.5" onClick={add}><Plus size={14}/> Añadir caso</button>
        )}
        <button type="button" className="btn-primary text-sm inline-flex items-center gap-1.5 ml-auto" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? <Loader2 size={14} className="animate-spin"/> : <Save size={14}/>} Guardar cambios
        </button>
        {dirty && <button type="button" className="btn-ghost text-sm" disabled={save.isPending} onClick={() => { setCases(data.cases); setError(''); setFresh(null); }}>Descartar</button>}
      </div>
    </div>
  );
}
