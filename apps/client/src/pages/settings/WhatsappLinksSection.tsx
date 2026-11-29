import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Plus, Trash2, Loader2, Copy, Check, ExternalLink } from 'lucide-react';

interface WaLink {
  slug: string; label: string; message: string; clicks: number; views: number; wrote: number; not_wrote: number; url: string;
}

function errorText(e: any): string {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido guardar. Inténtalo de nuevo.');
}

function LinkRow({ link }: { link: WaLink }) {
  const qc = useQueryClient();
  const [copied, setCopied] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['whatsapp-links'] });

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
          {link.views} {link.views === 1 ? 'visita' : 'visitas'} · {link.clicks} {link.clicks === 1 ? 'abrió' : 'abrieron'} WhatsApp · {link.wrote} {link.wrote === 1 ? 'escribió' : 'escribieron'} · <strong className={link.not_wrote ? 'text-amber-700' : ''}>{link.not_wrote} no {link.not_wrote === 1 ? 'escribió' : 'escribieron'}</strong>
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

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-gray-400">
          Con campaña: <code className="bg-gray-50 px-1 rounded">{link.url}?utm_campaign=nombre</code>
        </p>
        <button type="button" disabled={remove.isPending}
          onClick={() => window.confirm(`¿Eliminar el enlace de ${link.label}? Quien lo tenga puesto en su perfil verá «enlace no disponible».`) && remove.mutate()}
          className="btn-ghost text-xs py-1.5 px-3 text-red-600 shrink-0" aria-label={`Eliminar el enlace de ${link.label}`}>
          <Trash2 size={13}/> Eliminar
        </button>
      </div>
      {remove.isError && <p className="text-xs text-red-500 mt-1">{errorText(remove.error)}</p>}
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
          Una dirección web por cada red social. Quien la abre escribe su mensaje y se le abre WhatsApp con ese texto, sin nada añadido.
          El origen se reconoce solo y queda apuntado en la ficha del contacto; si añades parámetros UTM al enlace, también se guardan.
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
        El origen viaja oculto en el mensaje y además se apunta cada clic. Si la persona borra el texto entero y escribe otro distinto en WhatsApp, puede perderse.
      </p>
    </div>
  );
}
