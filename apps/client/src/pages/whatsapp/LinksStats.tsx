import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ChevronDown, ChevronUp, Link2 } from 'lucide-react';

interface WaLink { slug: string; label: string; views: number; clicks: number; wrote: number; not_wrote: number; }

/**
 * Resumen de los enlaces de WhatsApp: cuántos abrieron la página, cuántos pulsaron «Abrir WhatsApp»,
 * cuántos llegaron a escribir y cuántos se quedaron sin escribir.
 */
export default function LinksStats() {
  const [open, setOpen] = useState(false);
  const { data } = useQuery<{ links: WaLink[] }>({
    queryKey: ['whatsapp-links'], staleTime: 60_000, refetchInterval: 120_000,
    queryFn: () => api.get('/whatsapp-links').then(r => r.data),
  });
  const links = data?.links ?? [];
  const sum = (k: 'views' | 'clicks' | 'wrote' | 'not_wrote') => links.reduce((a, l) => a + (l[k] ?? 0), 0);
  if (!links.length || sum('views') + sum('clicks') === 0) return null;

  return (
    <div className="mt-2 rounded-lg border border-gray-100 bg-gray-50 text-xs">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="w-full flex items-center gap-2 px-3 py-2 text-left">
        <Link2 size={13} className="text-gray-400 shrink-0"/>
        <span className="flex-1 text-gray-600">
          Enlaces: <strong className="text-gray-900">{sum('clicks')}</strong> abrieron WhatsApp ·{' '}
          <strong className="text-emerald-700">{sum('wrote')}</strong> escribieron ·{' '}
          <strong className="text-amber-700">{sum('not_wrote')}</strong> no escribieron
        </span>
        {open ? <ChevronUp size={14} className="text-gray-400"/> : <ChevronDown size={14} className="text-gray-400"/>}
      </button>
      {open && (
        <div className="px-3 pb-3">
          <table className="w-full">
            <thead>
              <tr className="text-[10px] uppercase tracking-wide text-gray-400">
                <th className="text-left font-semibold py-1">Enlace</th>
                <th className="text-right font-semibold py-1" title="Veces que se abrió la página del enlace">Visitas</th>
                <th className="text-right font-semibold py-1" title="Pulsaron «Abrir WhatsApp»">Abrieron</th>
                <th className="text-right font-semibold py-1">Escribieron</th>
                <th className="text-right font-semibold py-1">No escribieron</th>
              </tr>
            </thead>
            <tbody>
              {links.map(l => (
                <tr key={l.slug} className="border-t border-gray-100 text-gray-700">
                  <td className="py-1.5 pr-2 truncate max-w-[110px]" title={l.label}>{l.label}</td>
                  <td className="py-1.5 text-right font-mono">{l.views}</td>
                  <td className="py-1.5 text-right font-mono">{l.clicks}</td>
                  <td className="py-1.5 text-right font-mono text-emerald-700">{l.wrote}</td>
                  <td className="py-1.5 text-right font-mono font-semibold text-amber-700">{l.not_wrote}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px] text-gray-400 mt-2">
            «No escribieron» son los que pulsaron el botón de abrir WhatsApp y no llegaron a mandar ningún mensaje.
          </p>
        </div>
      )}
    </div>
  );
}
