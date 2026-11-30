import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Loader2, Copy, Check, ExternalLink } from 'lucide-react';

interface Config { enabled: boolean; title: string; subtitle: string; welcome: string; placeholder: string; position: 'right' | 'left'; show_active: boolean; color: string; style: 'solid' | 'glass'; allowed_origins: string[]; }
interface Data { config: Config; brand_color: string; snippet: string; demo: string; }

function errorText(e: any): string {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido guardar. Inténtalo de nuevo.');
}

export default function WebChatSection() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery<Data>({ queryKey: ['webchat-settings'], queryFn: () => api.get('/webchat/settings').then(r => r.data) });
  const [form, setForm] = useState<Config | null>(null);
  const [origins, setOrigins] = useState('');
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => { if (data?.config) { setForm(data.config); setOrigins(data.config.allowed_origins.join('\n')); } }, [data?.config]);

  const save = useMutation({
    mutationFn: (enabled?: boolean) => api.put('/webchat/settings', {
      ...form, ...(enabled === undefined ? {} : { enabled }),
      allowed_origins: origins.split(/[\n,;\s]+/).map(s => s.trim()).filter(Boolean),
    }).then(r => r.data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['webchat-settings'] }); setSaved(true); setTimeout(() => setSaved(false), 2500); },
  });

  if (isLoading || !form || !data) return <Loader2 className="animate-spin text-gray-300" size={22}/>;
  const set = <K extends keyof Config>(k: K, v: Config[K]) => setForm({ ...form, [k]: v });
  const copy = async () => { await navigator.clipboard.writeText(data.snippet); setCopied(true); setTimeout(() => setCopied(false), 2000); };

  return (
    <div className="space-y-5 max-w-2xl">
      <div>
        <h2 className="font-bold text-gray-900">Chat de la web</h2>
        <p className="text-sm text-gray-500 mt-1">
          Un chat para tu página web atendido por el mismo agente que el WhatsApp, con las mismas reglas.
          Las conversaciones llegan a la bandeja de WhatsApp marcadas como «Web» y puedes contestar tú desde ahí.
        </p>
      </div>

      <div className={`rounded-xl border p-4 flex items-center justify-between gap-4 ${form.enabled ? 'border-emerald-200 bg-emerald-50/50' : 'border-gray-200 bg-gray-50'}`}>
        <div>
          <p className="text-sm font-semibold text-gray-900">{form.enabled ? 'El chat está activado' : 'El chat está desactivado'}</p>
          <p className="text-xs text-gray-500 mt-0.5">{form.enabled ? 'Se muestra en las webs donde hayas pegado el código.' : 'Aunque el código esté pegado en tu web, no se muestra.'}</p>
        </div>
        <button type="button" disabled={save.isPending} onClick={() => { set('enabled', !form.enabled); save.mutate(!form.enabled); }}
          className={form.enabled ? 'btn-ghost text-sm shrink-0' : 'btn-primary text-sm shrink-0'}>
          {form.enabled ? 'Desactivar' : 'Activar'}
        </button>
      </div>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-gray-900">1. Pega este código en tu web</h3>
        <p className="text-xs text-gray-500">Ponlo justo antes de <code className="bg-gray-100 px-1 rounded">&lt;/body&gt;</code>, o en el apartado de «código personalizado» o «scripts» de tu web (en Systeme.io: ajustes de la página → código del pie). Es una sola línea y vale para todas tus páginas.</p>
        <div className="flex items-center gap-2">
          <code className="flex-1 min-w-0 bg-gray-900 text-emerald-200 rounded-lg px-3 py-2.5 text-xs break-all select-all">{data.snippet}</code>
          <button type="button" onClick={copy} className="btn-ghost text-xs py-2 px-3 shrink-0">
            {copied ? <><Check size={13}/> Copiado</> : <><Copy size={13}/> Copiar</>}
          </button>
        </div>
        <a href={data.demo} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--primary)' }}>
          <ExternalLink size={12}/> Ver el chat funcionando en una página de prueba
        </a>
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-gray-900">2. Textos del chat</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="label" htmlFor="wc-title">Nombre que aparece arriba</label>
            <input id="wc-title" className="input" maxLength={60} value={form.title} onChange={e => set('title', e.target.value)}/>
          </div>
          <div>
            <label className="label" htmlFor="wc-subtitle">Línea de debajo</label>
            <input id="wc-subtitle" className="input" maxLength={80} value={form.subtitle} onChange={e => set('subtitle', e.target.value)}/>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="wc-welcome">Mensaje de bienvenida</label>
            <textarea id="wc-welcome" rows={2} className="input resize-none" maxLength={300} value={form.welcome} onChange={e => set('welcome', e.target.value)}/>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="wc-placeholder">Texto de la caja de escribir</label>
            <input id="wc-placeholder" className="input" maxLength={60} value={form.placeholder} onChange={e => set('placeholder', e.target.value)}/>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <fieldset>
            <legend className="label">Dónde se coloca</legend>
            <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden text-sm">
              {([['left', 'Abajo a la izquierda'], ['right', 'Abajo a la derecha']] as const).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={form.position === k} onClick={() => set('position', k)}
                  className={`px-3 py-2 ${form.position === k ? 'font-semibold text-white' : 'text-gray-600 hover:bg-gray-50'}`}
                  style={form.position === k ? { background: 'var(--primary)' } : undefined}>
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="flex items-start gap-2 text-sm text-gray-700 cursor-pointer sm:mt-6">
            <input type="checkbox" className="mt-1" checked={form.show_active} onChange={e => set('show_active', e.target.checked)}/>
            <span>
              Mostrar «Activo ahora»
              <span className="block text-xs text-gray-500">Un punto verde en la foto y en el botón, y el texto «Activo ahora» en la ventana del chat.</span>
            </span>
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="label" htmlFor="wc-color">Color del chat</label>
            <div className="flex items-center gap-2">
              <input id="wc-color" type="color" value={form.color || data.brand_color} onChange={e => set('color', e.target.value)}
                className="h-10 w-14 rounded-lg border border-gray-200 bg-white p-1 cursor-pointer"/>
              <code className="text-xs text-gray-600">{(form.color || data.brand_color).toUpperCase()}</code>
              {form.color && form.color.toLowerCase() !== data.brand_color.toLowerCase() && (
                <button type="button" onClick={() => set('color', '')} className="btn-ghost text-xs py-1 px-2">Usar el de mi marca</button>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-1">{form.color ? 'Color propio para el chat.' : 'Ahora usa el color de tu marca.'} Elige uno oscuro o intenso: el texto de encima va en blanco.</p>
          </div>
          <fieldset>
            <legend className="label">Aspecto</legend>
            <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden text-sm">
              {([['solid', 'Liso'], ['glass', 'Cristal']] as const).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={form.style === k} onClick={() => set('style', k)}
                  className={`px-4 py-2 ${form.style === k ? 'font-semibold text-white' : 'text-gray-600 hover:bg-gray-50'}`}
                  style={form.style === k ? { background: 'var(--primary)' } : undefined}>
                  {label}
                </button>
              ))}
            </div>
            <p className="text-xs text-gray-500 mt-1">«Cristal» hace la ventana translúcida y deja ver tu web difuminada por detrás, con brillos y bordes redondeados.</p>
          </fieldset>
        </div>
        <p className="text-xs text-gray-400">La foto es la misma de tus enlaces de WhatsApp. Guarda y abre la página de prueba para ver cómo queda.</p>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-gray-900">3. Webs donde puede usarse</h3>
        <label className="label" htmlFor="wc-origins">Dominios permitidos, uno por línea</label>
        <textarea id="wc-origins" rows={3} className="input font-mono text-xs" value={origins} onChange={e => setOrigins(e.target.value)} placeholder={'www.tuempresa.com\nwww.tuempresa.com'}/>
        <p className="text-xs text-gray-500">
          {origins.trim()
            ? 'El chat solo se mostrará en estos dominios (y en sus subdominios).'
            : 'Ahora mismo está vacío: el chat funcionaría en cualquier web que copie tu código. Añade tus dominios para que solo funcione en los tuyos.'}
        </p>
      </section>

      <div className="flex items-center gap-3">
        <button type="button" onClick={() => save.mutate(undefined)} disabled={save.isPending} className="btn-primary text-sm">
          {save.isPending ? <Loader2 size={14} className="animate-spin"/> : null} Guardar cambios
        </button>
        {saved && <span className="text-sm text-emerald-700">Guardado</span>}
        {save.isError && <span className="text-sm text-red-600">{errorText(save.error)}</span>}
      </div>
    </div>
  );
}
