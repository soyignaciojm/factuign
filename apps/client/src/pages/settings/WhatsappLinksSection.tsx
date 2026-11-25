import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Plus, Trash2, Loader2, Copy, Check, ExternalLink, Save } from 'lucide-react';

interface WaLink {
  slug: string; label: string; message: string; clicks: number; views: number; url: string;
}

function errorText(e: any): string {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido guardar. Inténtalo de nuevo.');
}

function LinkRow({ link }: { link: WaLink }) {
  const qc = useQueryClient();
  const [message, setMessage] = useState(link.message);
  const [copied, setCopied] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['whatsapp-links'] });

  const save = useMutation({
    mutationFn: () => api.put(`/whatsapp-links/${link.slug}`, { message }),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: () => api.delete(`/whatsapp-links/${link.slug}`), onSuccess: refresh });

  const copy = async () => {
    await navigator.clipboard.writeText(link.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="border border-gray-100 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold text-sm text-gray-900">{link.label}</p>
        <p className="text-xs text-gray-400 whitespace-nowrap">
          {link.views} {link.views === 1 ? 'visita' : 'visitas'} · {link.clicks} {link.clicks === 1 ? 'clic' : 'clics'} a WhatsApp
        </p>
      </div>

      <div className="flex items-center gap-2">
        <code className="flex-1 min-w-0 truncate bg-gray-50 border border-gray-100 rounded-lg px-3 py-2 text-xs text-gray-700">{link.url}</code>
        <button type="button" onClick={copy} className="btn-ghost text-xs py-1.5 px-3 shrink-0">
          {copied ? <><Check size={13}/> Copiado</> : <><Copy size={13}/> Copiar</>}
        </button>
        <a href={link.url} target="_blank" rel="noreferrer" className="btn-ghost text-xs py-1.5 px-3 shrink-0">
          <ExternalLink size={13}/> Abrir
        </a>
      </div>

      <div>
        <label className="label">Primera línea del mensaje (identifica el origen)</label>
        <div className="flex gap-2">
          <input value={message} onChange={e => setMessage(e.target.value)} maxLength={200} className="input flex-1"/>
          <button type="button" onClick={() => save.mutate()} disabled={save.isPending || message.trim() === link.message || !message.trim()}
            className="btn-primary text-xs py-1.5 px-3 disabled:opacity-40 shrink-0">
            {save.isPending ? <Loader2 size={13} className="animate-spin"/> : <Save size={13}/>} Guardar
          </button>
          <button type="button" disabled={remove.isPending}
            onClick={() => window.confirm(`¿Eliminar el enlace de ${link.label}? Quien lo tenga puesto en su perfil verá «enlace no disponible».`) && remove.mutate()}
            className="btn-ghost text-xs py-1.5 px-3 text-red-600 shrink-0" aria-label={`Eliminar el enlace de ${link.label}`}>
            <Trash2 size={13}/>
          </button>
        </div>
        {save.isError && <p className="text-xs text-red-500 mt-1">{errorText(save.error)}</p>}
        {remove.isError && <p className="text-xs text-red-500 mt-1">{errorText(remove.error)}</p>}
      </div>
    </div>
  );
}

export default function WhatsappLinksSection() {
  const qc = useQueryClient();
  const [label, setLabel] = useState('');

  const { data, isLoading } = useQuery<{ number: string; links: WaLink[] }>({
    queryKey: ['whatsapp-links'],
    queryFn: () => api.get('/whatsapp-links').then(r => r.data),
  });

  const create = useMutation({
    mutationFn: () => api.post('/whatsapp-links', { label: label.trim() }),
    onSuccess: () => { setLabel(''); qc.invalidateQueries({ queryKey: ['whatsapp-links'] }); },
  });

  if (isLoading) return <Loader2 className="animate-spin text-gray-300" size={22}/>;

  return (
    <div className="space-y-4 max-w-2xl">
      <div>
        <h2 className="font-bold text-gray-900">Enlaces de WhatsApp</h2>
        <p className="text-sm text-gray-500 mt-1">
          Una dirección web por cada red social. Quien la abre escribe su mensaje, se le abre WhatsApp y te llega con el origen
          en la primera línea, así el agente responde y el lead queda marcado con la red de la que viene.
        </p>
      </div>

      {!data?.number && (
        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
          No hay número de WhatsApp configurado. Ponlo en Integraciones → YCloud para que los enlaces funcionen.
        </p>
      )}

      {(data?.links ?? []).map(l => <LinkRow key={l.slug} link={l}/>)}
      {data?.links?.length === 0 && <p className="text-sm text-gray-500">Aún no hay enlaces. Crea el primero abajo.</p>}

      <div className="border border-dashed border-gray-200 rounded-xl p-4">
        <label className="label">Nuevo origen</label>
        <div className="flex gap-2">
          <input value={label} onChange={e => setLabel(e.target.value)} maxLength={40} className="input flex-1"
            placeholder="TikTok, Facebook, firma del correo…"
            onKeyDown={e => { if (e.key === 'Enter' && label.trim()) create.mutate(); }}/>
          <button type="button" onClick={() => create.mutate()} disabled={!label.trim() || create.isPending}
            className="btn-primary text-sm disabled:opacity-40">
            {create.isPending ? <Loader2 size={14} className="animate-spin"/> : <Plus size={14}/>} Crear enlace
          </button>
        </div>
        {create.isError && <p className="text-xs text-red-500 mt-1">{errorText(create.error)}</p>}
      </div>

      <p className="text-xs text-gray-400">
        El origen se reconoce por la primera línea del mensaje. Si la persona la borra antes de enviar, el lead entra igual pero sin origen.
      </p>
    </div>
  );
}
