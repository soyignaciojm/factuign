import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ask } from '@/lib/confirm';
import { Loader2, Package, ChevronDown, Plus, Trash2, Save } from 'lucide-react';

interface Product {
  id: string; name: string; active: boolean; kind: string;
  what: string; who: string; signals: string; not_for: string; extras: string; next: string;
}
interface Data { products: Product[]; kinds: { key: string; title: string }[]; max: number }

function errorText(e: any): string {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido guardar. Inténtalo de nuevo.');
}

function Field({ label, help, value, rows, max, onChange }: { label: string; help: string; value: string; rows: number; max: number; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="text-xs font-medium text-gray-700">{label}</label>
      <p className="text-xs text-gray-500">{help}</p>
      <textarea className="input w-full text-sm mt-1" rows={rows} maxLength={max} value={value} onChange={e => onChange(e.target.value)}/>
    </div>
  );
}

function ProductCard({ value, kinds, startOpen, onChange, onRemove }: {
  value: Product; kinds: Data['kinds']; startOpen: boolean; onChange: (p: Product) => void; onRemove: () => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const set = (patch: Partial<Product>) => onChange({ ...value, ...patch });
  const kind = kinds.find(k => k.key === value.kind)?.title ?? '';

  return (
    <div className="rounded-xl border border-gray-100 bg-white/60">
      <div className="flex items-start gap-3 p-3">
        <button type="button" onClick={() => setOpen(o => !o)} className="flex-1 min-w-0 flex items-start gap-3 text-left">
          <div className="mt-0.5 shrink-0 text-gray-400"><Package size={15}/></div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium text-gray-900">{value.name || 'Producto nuevo'}</span>
              {kind && <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100">{kind}</span>}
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
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-gray-700">Nombre</label>
              <input className="input w-full text-sm mt-1" maxLength={80} value={value.name} placeholder="Nombre del producto o servicio" onChange={e => set({ name: e.target.value })}/>
            </div>
            <div>
              <label className="text-xs font-medium text-gray-700">Tipo</label>
              <select className="input w-full text-sm mt-1" value={value.kind} onChange={e => set({ kind: e.target.value })}>
                {kinds.map(k => <option key={k.key} value={k.key}>{k.title}</option>)}
              </select>
            </div>
          </div>
          <Field label="Qué es y qué resuelve" help="En dos o tres frases, como se lo contarías a un cliente. Sin precios: los precios salen de la base de conocimiento." rows={3} max={700} value={value.what} onChange={v => set({ what: v })}/>
          <Field label="Para quién es" help="Qué tipo de negocio o de persona lo necesita." rows={2} max={400} value={value.who} onChange={v => set({ who: v })}/>
          <Field label="Señales de que encaja" help="Lo que suele contar alguien a quien le sirve. Con esto el agente decide qué ofrecer sin preguntarle qué quiere." rows={3} max={600} value={value.signals} onChange={v => set({ signals: v })}/>
          <Field label="Cuándo no encaja" help="Para que el agente no lo ofrezca donde no toca y diga con honestidad que no es lo suyo." rows={2} max={400} value={value.not_for} onChange={v => set({ not_for: v })}/>
          <Field label="Ampliaciones o combinaciones" help="Lo que puede comentar si el producto solo no basta. Déjalo vacío si no hay." rows={2} max={400} value={value.extras} onChange={v => set({ extras: v })}/>
          <div>
            <label className="text-xs font-medium text-gray-700">Siguiente paso</label>
            <p className="text-xs text-gray-500">A dónde lleva el agente a quien encaja: una demo, una videollamada, una inscripción.</p>
            <input className="input w-full text-sm mt-1" maxLength={200} value={value.next} onChange={e => set({ next: e.target.value })}/>
          </div>
          <button type="button" className="btn-ghost text-sm inline-flex items-center gap-1.5 text-red-600" onClick={onRemove}>
            <Trash2 size={14}/> Quitar de la lista
          </button>
        </div>
      )}
    </div>
  );
}

/** Lo que ofrece el negocio y para quién es cada cosa: con esto el agente decide qué encaja. Solo el administrador. */
export default function AgentProductsSection() {
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery<Data>({
    queryKey: ['agent-products'], queryFn: () => api.get('/agent-rules/products').then(r => r.data), retry: false,
  });
  const [items, setItems] = useState<Product[]>([]);
  const [fresh, setFresh] = useState<number | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { if (data) setItems(data.products); }, [data]);

  const save = useMutation({
    mutationFn: () => api.put('/agent-rules/products', { products: items }).then(r => r.data),
    onSuccess: (d: { products: Product[] }) => { qc.setQueryData(['agent-products'], (old: Data | undefined) => (old ? { ...old, products: d.products } : old)); setError(''); setFresh(null); },
    onError: e => setError(errorText(e)),
  });

  if (isLoading) return <Loader2 className="animate-spin text-gray-300" size={22}/>;
  if (isError || !data) return null;
  const dirty = JSON.stringify(items) !== JSON.stringify(data.products);
  const remove = async (i: number) => {
    if (await ask(`«${items[i].name || 'Sin nombre'}» se quitará de la lista y el agente dejará de ofrecerlo cuando guardes.`, 'Quitar de la lista')) {
      setItems(xs => xs.filter((_, j) => j !== i));
    }
  };
  const add = () => {
    setItems(xs => [...xs, { id: '', name: '', active: true, kind: data.kinds[0]?.key ?? 'programa', what: '', who: '', signals: '', not_for: '', extras: '', next: '' }]);
    setFresh(items.length);
  };

  return (
    <div className="card p-6 space-y-4">
      <div className="border-b border-gray-100 pb-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-purple-50 flex items-center justify-center shrink-0"><Package size={16} className="text-purple-600"/></div>
        <div className="flex-1">
          <h3 className="font-semibold text-gray-900">Qué ofreces y para quién</h3>
          <p className="text-sm text-gray-500 mt-0.5">
            Con esta lista el agente decide qué le encaja a cada persona por lo que cuenta de su problema, sin preguntarle qué programa quiere.
            Vale para WhatsApp, el chat de la web y los borradores de correo. Quien llega de una campaña sigue recibiendo solo lo de esa campaña.
            Un cambio vale desde el siguiente mensaje.
          </p>
        </div>
      </div>

      <div className="space-y-2">
        {items.map((p, i) => (
          <ProductCard key={p.id || `nuevo-${i}`} value={p} kinds={data.kinds} startOpen={fresh === i}
            onChange={next => setItems(xs => xs.map((x, j) => (j === i ? next : x)))} onRemove={() => remove(i)}/>
        ))}
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-2 flex-wrap">
        {items.length < data.max && (
          <button type="button" className="btn-ghost text-sm inline-flex items-center gap-1.5" onClick={add}><Plus size={14}/> Añadir producto o servicio</button>
        )}
        <button type="button" className="btn-primary text-sm inline-flex items-center gap-1.5 ml-auto" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? <Loader2 size={14} className="animate-spin"/> : <Save size={14}/>} Guardar cambios
        </button>
        {dirty && <button type="button" className="btn-ghost text-sm" disabled={save.isPending} onClick={() => { setItems(data.products); setError(''); setFresh(null); }}>Descartar</button>}
      </div>
    </div>
  );
}
