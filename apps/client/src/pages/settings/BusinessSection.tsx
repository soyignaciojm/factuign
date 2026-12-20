import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Plus, Trash2, Loader2, Save, Check, AlertTriangle } from 'lucide-react';

interface CallCase { key: string; label: string; when: string; active?: boolean; know?: string[]; questions?: string[]; tell?: string; fallback?: string; }
const KNOW: { key: string; title: string }[] = [
  { key: 'business', title: 'Su empresa y a qué se dedica' },
  { key: 'need', title: 'Qué necesita o qué quiere conseguir' },
  { key: 'tools', title: 'Cómo lo hacen hoy y qué herramientas usan' },
  { key: 'volume', title: 'Cuántas personas son o qué volumen manejan' },
  { key: 'urgency', title: 'Para cuándo lo quiere' },
  { key: 'budget', title: 'Qué presupuesto maneja (se pregunta una vez)' },
];
const MAX_QUESTIONS = 5;
interface Pipeline { key: string; label: string; tag: string; when: string; }
interface Profile {
  signer_name: string; signer_role: string; show_photo: boolean; privacy_url: string; no_teach: string;
  call_cases: CallCase[]; phone_call: { enabled: boolean; topics: string };
  pipelines: Pipeline[]; default_pipeline: string;
}
interface Resp { ready: boolean; profile: Profile; has_photo: boolean; systeme: boolean; }

const errorText = (e: any) => { const m = e?.response?.data?.message; return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido guardar.'); };

function Block({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="card p-6">
      <h3 className="font-semibold text-gray-900">{title}</h3>
      <p className="text-sm text-gray-500 mt-1 mb-4">{hint}</p>
      {children}
    </section>
  );
}

/** Lo que distingue a esta empresa: quién firma, de qué no se dan clases gratis, cuándo hay videollamada o llamada y sus embudos. */
export default function BusinessSection() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery<Resp>({ queryKey: ['business'], queryFn: () => api.get('/company/business').then(r => r.data) });
  const [p, setP] = useState<Profile | null>(null);
  useEffect(() => { if (data?.profile) setP(data.profile); }, [data]);
  const save = useMutation({
    mutationFn: () => api.put('/company/business', p),
    onSuccess: r => { qc.setQueryData(['business'], r.data); },
  });

  if (isLoading || !p) return <div className="card p-6"><Loader2 className="animate-spin text-gray-300" size={18}/></div>;
  const set = (patch: Partial<Profile>) => { save.reset(); setP({ ...p, ...patch }); };
  const setCase = (i: number, patch: Partial<CallCase>) => set({ call_cases: p.call_cases.map((c, n) => n === i ? { ...c, ...patch } : c) });
  const setPipe = (i: number, patch: Partial<Pipeline>) => set({ pipelines: p.pipelines.map((c, n) => n === i ? { ...c, ...patch } : c) });

  return (
    <div className="space-y-5 max-w-3xl">
      <div>
        <h2 className="text-lg font-bold text-gray-900">Negocio y reglas del agente</h2>
        <p className="text-sm text-gray-500">Lo que hace que el programa hable y firme como tu empresa. El procedimiento del agente (una pregunta por mensaje, pedir nombre y correo, seguimientos, seguridad) es el mismo para todos; aquí defines lo tuyo.</p>
      </div>

      {!data?.ready && (
        <div className="card p-4 flex items-start gap-3 border-amber-200">
          <AlertTriangle size={18} className="text-amber-600 mt-0.5 shrink-0" aria-hidden="true"/>
          <p className="text-sm text-amber-800">Todavía no se puede guardar: falta aplicar la actualización 032 de la base de datos. Mientras tanto se usan los valores que ves.</p>
        </div>
      )}

      <Block title="Quién firma" hint="La persona en cuyo nombre escribe el programa: firma de los correos, remitente y «soy el asistente de…». Si lo dejas vacío, firma la empresa.">
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="label" htmlFor="bz-name">Nombre y apellidos</label>
            <input id="bz-name" className="input" maxLength={80} value={p.signer_name} onChange={e => set({ signer_name: e.target.value })} placeholder="Marta Ruiz"/>
          </div>
          <div>
            <label className="label" htmlFor="bz-role">A qué se dedica</label>
            <input id="bz-role" className="input" maxLength={160} value={p.signer_role} onChange={e => set({ signer_role: e.target.value })} placeholder="consultora de marketing y formadora"/>
          </div>
        </div>
        <label className="flex items-center gap-2 mt-4 text-sm text-gray-700">
          <input type="checkbox" checked={p.show_photo} onChange={e => set({ show_photo: e.target.checked })}/>
          Poner la foto en la firma de los correos
        </label>
        {p.show_photo && !data?.has_photo && <p className="text-xs text-amber-700 mt-1">Aún no hay foto subida: súbela en «Enlaces de WhatsApp» y aparecerá en la firma.</p>}
      </Block>

      <Block title="Política de privacidad" hint="La dirección de la página de tu web donde la tienes. Con ella, quien entra por uno de tus enlaces de WhatsApp tiene que aceptarla antes de escribirte, y queda apuntado en su ficha.">
        <label className="label" htmlFor="bz-privacy">Dirección de la página</label>
        <input id="bz-privacy" type="url" className="input" maxLength={300} value={p.privacy_url ?? ''} onChange={e => set({ privacy_url: e.target.value })} placeholder="https://tuempresa.com/privacidad"/>
        <p className="text-xs text-gray-500 mt-1">Tiene que empezar por https://. Vacío = no se pide.</p>
      </Block>

      <Block title="Lo que el agente no explica gratis" hint="El agente es comercial: no da clases ni asesoría por el chat, lleva a la persona a tu formación o servicio. Escribe aquí qué no debe explicar ni enseñar.">
        <label className="label" htmlFor="bz-teach">El agente no debe…</label>
        <textarea id="bz-teach" rows={2} className="input" maxLength={400} value={p.no_teach} onChange={e => set({ no_teach: e.target.value })}
          placeholder="explicar cómo se hace una campaña de anuncios ni revisar la web de nadie"/>
      </Block>

      <Block title="Cuándo se da videollamada" hint="El agente solo reserva videollamada contigo en estos casos, y antes recoge todos los datos. Para cualquier otra cosa responde él o te pasa nota.">
        <div className="space-y-3">
          {p.call_cases.map((c, i) => (
            <div key={i} className="rounded-xl border border-gray-100 p-3">
            <div className="grid sm:grid-cols-[1fr_1.4fr_auto] gap-3 items-end">
              <div>
                <label className="label" htmlFor={`bz-cl-${i}`}>Caso</label>
                <input id={`bz-cl-${i}`} className="input" maxLength={80} value={c.label} onChange={e => setCase(i, { label: e.target.value })} placeholder="Proyecto a medida"/>
              </div>
              <div>
                <label className="label" htmlFor={`bz-cw-${i}`}>Quién encaja</label>
                <input id={`bz-cw-${i}`} className="input" maxLength={240} value={c.when} onChange={e => setCase(i, { when: e.target.value })} placeholder="una empresa que quiere un proyecto a medida"/>
              </div>
              <button type="button" className="btn-ghost text-xs py-2 px-2" aria-label={`Quitar el caso ${c.label}`} onClick={() => set({ call_cases: p.call_cases.filter((_, n) => n !== i) })}><Trash2 size={15}/></button>
            </div>
            <label className="flex items-center gap-2 mt-3 text-sm text-gray-700">
              <input type="checkbox" checked={c.active !== false} onChange={e => setCase(i, { active: e.target.checked })}/>
              Activo (si lo apagas, el agente deja de dar cita por este caso)
            </label>
            <details className="mt-2">
              <summary className="text-sm text-gray-600 cursor-pointer select-none">Qué pregunta y qué dice antes de reservar</summary>
              <div className="mt-3 space-y-4">
                <div>
                  <p className="label">Qué tiene que saber antes de reservar</p>
                  <p className="text-xs text-gray-500">Si falta algo de lo marcado, el agente lo pregunta antes de reservar.</p>
                  <div className="mt-1.5 grid sm:grid-cols-2 gap-x-4 gap-y-1.5">
                    {KNOW.map(k => (
                      <label key={k.key} className="flex items-start gap-2 text-sm text-gray-700 cursor-pointer">
                        <input type="checkbox" className="mt-1" checked={(c.know ?? []).includes(k.key)}
                          onChange={e => setCase(i, { know: e.target.checked ? [...(c.know ?? []), k.key] : (c.know ?? []).filter(x => x !== k.key) })}/>
                        <span>{k.title}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="label">Preguntas propias</p>
                  <p className="text-xs text-gray-500">Escríbelas como se las harías tú a la persona. Hasta {MAX_QUESTIONS}.</p>
                  <div className="mt-1.5 space-y-2">
                    {(c.questions ?? []).map((q, n) => (
                      <div key={n} className="flex gap-2">
                        <input className="input flex-1" maxLength={200} value={q} aria-label={`Pregunta ${n + 1}`} placeholder="¿Qué aplicación te interesa?"
                          onChange={e => setCase(i, { questions: (c.questions ?? []).map((x, m) => (m === n ? e.target.value : x)) })}/>
                        <button type="button" className="btn-ghost text-xs py-2 px-2" aria-label="Quitar la pregunta" onClick={() => setCase(i, { questions: (c.questions ?? []).filter((_, m) => m !== n) })}><Trash2 size={15}/></button>
                      </div>
                    ))}
                  </div>
                  <button type="button" className="btn-ghost text-xs mt-2" disabled={(c.questions ?? []).length >= MAX_QUESTIONS} onClick={() => setCase(i, { questions: [...(c.questions ?? []), ''] })}><Plus size={13}/> Añadir pregunta</button>
                </div>
                <div>
                  <label className="label" htmlFor={`bz-ct-${i}`}>Qué le dice antes de reservar</label>
                  <p className="text-xs text-gray-500">Condiciones que debe conocer (coste, forma de trabajo…). El programa se las envía tal cual, una vez, y le pregunta si le encaja. Vacío = no se dice nada.</p>
                  <textarea id={`bz-ct-${i}`} className="input mt-1" rows={3} maxLength={900} value={c.tell ?? ''} onChange={e => setCase(i, { tell: e.target.value })}/>
                </div>
                <div>
                  <label className="label" htmlFor={`bz-cf-${i}`}>Si lo que busca no encaja</label>
                  <textarea id={`bz-cf-${i}`} className="input mt-1" rows={2} maxLength={400} value={c.fallback ?? ''} onChange={e => setCase(i, { fallback: e.target.value })} placeholder="ofrécele un desarrollo a medida"/>
                </div>
              </div>
            </details>
            </div>
          ))}
        </div>
        <button type="button" className="btn-ghost text-sm mt-3" disabled={p.call_cases.length >= 8} onClick={() => set({ call_cases: [...p.call_cases, { key: '', label: '', when: '', active: true, know: ['business', 'need'], questions: [], tell: '', fallback: '' }] })}><Plus size={15}/> Añadir caso</button>
        {p.call_cases.length === 0 && <p className="text-xs text-gray-500 mt-2">Sin casos, el agente nunca reservará videollamada: te pasará nota.</p>}
      </Block>

      <Block title="Llamada por teléfono" hint="Para quien está interesado en una formación con fecha y solo necesita que le concreten algo: en lugar de videollamada, le llamas tú. El agente recoge sus datos y te avisa.">
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={p.phone_call.enabled} onChange={e => set({ phone_call: { ...p.phone_call, enabled: e.target.checked } })}/>
          Ofrecer llamada por teléfono
        </label>
        {p.phone_call.enabled && (
          <div className="mt-3">
            <label className="label" htmlFor="bz-topics">Cuando necesite que le concreten…</label>
            <input id="bz-topics" className="input" maxLength={240} value={p.phone_call.topics} onChange={e => set({ phone_call: { ...p.phone_call, topics: e.target.value } })}
              placeholder="el precio, la forma de pago o las condiciones"/>
          </div>
        )}
      </Block>

      <Block title="Embudos comerciales (opcional)" hint={data?.systeme ? 'El agente propone el embudo de cada interesado y, al convertirlo en cliente, se le pone esa etiqueta en Systeme.io.' : 'Solo hacen falta si usas Systeme.io: cada embudo es una etiqueta. Sin Systeme.io conectado puedes dejarlo vacío.'}>
        <div className="space-y-3">
          {p.pipelines.map((c, i) => (
            <div key={i} className="rounded-xl border border-gray-100 p-3 grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
              <div>
                <label className="label" htmlFor={`bz-pl-${i}`}>Nombre</label>
                <input id={`bz-pl-${i}`} className="input" maxLength={60} value={c.label} onChange={e => setPipe(i, { label: e.target.value, key: c.key || '' })} placeholder="Curso de enero"/>
              </div>
              <div>
                <label className="label" htmlFor={`bz-pt-${i}`}>Etiqueta en Systeme.io</label>
                <input id={`bz-pt-${i}`} className="input" maxLength={60} value={c.tag} onChange={e => setPipe(i, { tag: e.target.value })} placeholder="curso-enero"/>
              </div>
              <button type="button" className="btn-ghost text-xs py-2 px-2" aria-label={`Quitar el embudo ${c.label}`} onClick={() => set({ pipelines: p.pipelines.filter((_, n) => n !== i) })}><Trash2 size={15}/></button>
              <div className="sm:col-span-3">
                <label className="label" htmlFor={`bz-pw-${i}`}>Quién va a este embudo</label>
                <input id={`bz-pw-${i}`} className="input" maxLength={240} value={c.when} onChange={e => setPipe(i, { when: e.target.value })} placeholder="Interesado en el curso de enero"/>
              </div>
            </div>
          ))}
        </div>
        <button type="button" className="btn-ghost text-sm mt-3" disabled={p.pipelines.length >= 12} onClick={() => set({ pipelines: [...p.pipelines, { key: '', label: '', tag: '', when: '' }] })}><Plus size={15}/> Añadir embudo</button>
        {p.pipelines.length > 1 && (
          <div className="mt-4 max-w-xs">
            <label className="label" htmlFor="bz-def">Si no encaja en ninguno</label>
            <select id="bz-def" className="input" value={p.default_pipeline} onChange={e => set({ default_pipeline: e.target.value })}>
              {p.pipelines.filter(x => x.key).map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
            </select>
          </div>
        )}
      </Block>

      <div className="flex items-center gap-3">
        <button type="button" className="btn-primary" disabled={save.isPending || !data?.ready} onClick={() => save.mutate()}>
          {save.isPending ? <Loader2 size={15} className="animate-spin"/> : <Save size={15}/>} Guardar
        </button>
        {save.isSuccess && <span className="text-sm text-emerald-600 inline-flex items-center gap-1"><Check size={14}/> Guardado</span>}
        {save.isError && <span className="text-sm text-red-600">{errorText(save.error)}</span>}
      </div>
    </div>
  );
}
