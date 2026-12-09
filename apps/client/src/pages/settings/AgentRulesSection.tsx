import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ask } from '@/lib/confirm';
import { Loader2, ScrollText, ChevronDown, Lock, RotateCcw, Save, ShieldCheck, Pencil } from 'lucide-react';

interface Rule {
  id: string; title: string; help: string; when?: string;
  group: 'comportamiento' | 'estilo' | 'proteccion';
  locked: boolean; required: string[];
  text: string; original: string; changed: boolean; changed_at: string | null; changed_by: string | null;
}
interface Data { rules: Rule[]; safeguards: { title: string; text: string }[] }

const GROUPS: { key: Rule['group']; label: string; hint: string }[] = [
  { key: 'comportamiento', label: 'Cómo se comporta', hint: 'Lo que hace y lo que no en cada situación. Mandan sobre el texto de tu negocio.' },
  { key: 'estilo', label: 'Cómo escribe', hint: 'Tono, longitud y formato de los mensajes.' },
  { key: 'proteccion', label: 'Protecciones', hint: 'Se muestran para que sepas qué hace, pero no se pueden cambiar desde aquí: de ellas depende la seguridad de tus clientes.' },
];

function errorText(e: any): string {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido guardar. Inténtalo de nuevo.');
}

function RuleCard({ rule }: { rule: Rule }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(rule.text);
  const [error, setError] = useState('');
  const done = (d: Data) => { qc.setQueryData(['agent-rules'], (old: Data | undefined) => old ? { ...old, rules: d.rules } : old); setError(''); };

  const save = useMutation({
    mutationFn: () => api.put(`/agent-rules/${rule.id}`, { text }).then(r => r.data),
    onSuccess: (d: Data) => { done(d); setText(d.rules.find(r => r.id === rule.id)?.text ?? text); },
    onError: e => setError(errorText(e)),
  });
  const reset = useMutation({
    mutationFn: () => api.delete(`/agent-rules/${rule.id}`).then(r => r.data),
    onSuccess: (d: Data) => { done(d); setText(rule.original); },
    onError: e => setError(errorText(e)),
  });

  const dirty = text.trim() !== rule.text.trim();
  const busy = save.isPending || reset.isPending;
  const restore = async () => {
    if (await ask(`La regla «${rule.title}» volverá al texto con el que venía. Lo que hayas escrito en ella se pierde.`, 'Restaurar el original')) reset.mutate();
  };

  return (
    <div className="rounded-xl border border-gray-100 bg-white/60">
      <button type="button" onClick={() => setOpen(o => !o)} className="w-full flex items-start gap-3 p-3 text-left">
        <div className="mt-0.5 shrink-0 text-gray-400">{rule.locked ? <Lock size={15}/> : <Pencil size={15}/>}</div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium text-gray-900">{rule.title}</span>
            {rule.changed && <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-100">Cambiada por ti</span>}
          </div>
          <p className="text-xs text-gray-500 mt-0.5">{rule.help}</p>
        </div>
        <ChevronDown size={16} className={`mt-1 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`}/>
      </button>

      {open && (
        <div className="px-3 pb-3 space-y-2">
          {rule.when && <p className="text-xs text-gray-500">{rule.when}</p>}
          {rule.locked ? (
            <p className="text-sm text-gray-700 whitespace-pre-wrap rounded-lg bg-gray-50 border border-gray-100 p-3">{rule.text}</p>
          ) : (
            <>
              <textarea className="input w-full text-sm leading-relaxed" rows={Math.min(18, Math.max(3, Math.ceil(text.length / 95) + 1))}
                value={text} maxLength={6000} onChange={e => setText(e.target.value)}/>
              {rule.required.length > 0 && (
                <p className="text-xs text-gray-500">
                  No quites {rule.required.map((w, i) => <span key={w}>{i > 0 && ' ni '}<code className="bg-gray-100 px-1 rounded">{w}</code></span>)}: es la palabra con la que el agente pone en marcha esta acción.
                </p>
              )}
              {error && <p className="text-xs text-red-600">{error}</p>}
              <div className="flex items-center gap-2 flex-wrap">
                <button type="button" className="btn-primary text-sm inline-flex items-center gap-1.5" disabled={!dirty || busy} onClick={() => save.mutate()}>
                  {save.isPending ? <Loader2 size={14} className="animate-spin"/> : <Save size={14}/>} Guardar
                </button>
                {dirty && <button type="button" className="btn-ghost text-sm" disabled={busy} onClick={() => { setText(rule.text); setError(''); }}>Descartar</button>}
                {rule.changed && (
                  <button type="button" className="btn-ghost text-sm inline-flex items-center gap-1.5" disabled={busy} onClick={restore}>
                    <RotateCcw size={14}/> Restaurar el original
                  </button>
                )}
                <span className="text-xs text-gray-400 ml-auto">{text.length} / 6000</span>
              </div>
              {rule.changed && rule.changed_at && (
                <p className="text-xs text-gray-400">Cambiada el {new Date(rule.changed_at).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}{rule.changed_by ? ` por ${rule.changed_by}` : ''}.</p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Reglas fijas del agente. El servidor solo las entrega al administrador: a los demás no se les muestra nada. */
export default function AgentRulesSection() {
  const { data, isLoading, isError } = useQuery<Data>({
    queryKey: ['agent-rules'], queryFn: () => api.get('/agent-rules').then(r => r.data), retry: false,
  });
  if (isLoading) return <Loader2 className="animate-spin text-gray-300" size={22}/>;
  if (isError || !data) return null;
  const changed = data.rules.filter(r => r.changed).length;

  return (
    <div className="card p-6 space-y-6">
      <div className="border-b border-gray-100 pb-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-purple-50 flex items-center justify-center shrink-0"><ScrollText size={16} className="text-purple-600"/></div>
        <div className="flex-1">
          <h3 className="font-semibold text-gray-900">Reglas fijas del agente</h3>
          <p className="text-sm text-gray-500 mt-0.5">
            Las normas que el agente sigue siempre, en WhatsApp y en el chat de la web, y que pesan más que el texto de tu negocio.
            Solo las ve y las cambia el administrador. Un cambio vale desde el siguiente mensaje.
            {changed > 0 && ` Tienes ${changed} ${changed === 1 ? 'regla cambiada' : 'reglas cambiadas'}.`}
          </p>
        </div>
      </div>

      {GROUPS.map(g => (
        <section key={g.key} className="space-y-2">
          <div>
            <h4 className="text-sm font-semibold text-gray-900">{g.label}</h4>
            <p className="text-xs text-gray-500">{g.hint}</p>
          </div>
          {data.rules.filter(r => r.group === g.key).map(r => <RuleCard key={r.id} rule={r}/>)}
        </section>
      ))}

      <section className="space-y-2">
        <div>
          <h4 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><ShieldCheck size={15} className="text-emerald-600"/> Lo que el programa comprueba por su cuenta</h4>
          <p className="text-xs text-gray-500">No son instrucciones al agente: son frenos que se aplican aunque el agente se equivoque. No se pueden cambiar desde aquí.</p>
        </div>
        <ul className="space-y-2">
          {data.safeguards.map(s => (
            <li key={s.title} className="rounded-xl border border-gray-100 bg-white/60 p-3">
              <p className="text-sm font-medium text-gray-900">{s.title}</p>
              <p className="text-xs text-gray-500 mt-0.5">{s.text}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
