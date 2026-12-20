import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Coins } from 'lucide-react';

export interface CostTotal { currency: string; ai: number; whatsapp: number; total: number; ai_calls: number; templates: number; search?: number; searches?: number }

/** Importe con su moneda. Los costes de IA son céntimos: por debajo de 1 se enseñan cuatro decimales. */
export function money(n: number, currency = 'USD'): string {
  const v = Number(n) || 0;
  const digits = Math.abs(v) > 0 && Math.abs(v) < 1 ? 4 : 2;
  try { return new Intl.NumberFormat('es-ES', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v); }
  catch { return `${v.toFixed(digits)} ${currency}`; }
}

/**
 * Coste de una conversación o de un cliente (IA + plantillas de WhatsApp). Solo lo ve el administrador:
 * a los demás el servidor les responde 403 y aquí no se pinta nada.
 */
export default function CostLine({ conversationId, clientId, card = false }: { conversationId?: string; clientId?: string; card?: boolean }) {
  const path = conversationId ? `/costs/conversation/${conversationId}` : `/costs/client/${clientId}`;
  const { data } = useQuery<{ ready: boolean; totals: CostTotal[] }>({
    queryKey: ['cost-line', path], queryFn: () => api.get(path).then(r => r.data), retry: false, staleTime: 15000, refetchInterval: 30000,
  });
  if (!data?.ready) return null;
  const totals = data.totals ?? [];
  const body = totals.length === 0
    ? <p className="text-xs text-gray-400">Todavía no ha generado ningún coste.</p>
    : totals.map(t => (
      <div key={t.currency} className="text-xs text-gray-600 space-y-0.5">
        <div className="flex justify-between"><span>Agente e IA ({t.ai_calls} consultas)</span><span className="font-medium text-gray-800">{money(t.ai, t.currency)}</span></div>
        <div className="flex justify-between"><span>Mensajes de WhatsApp de pago ({t.templates})</span><span className="font-medium text-gray-800">{money(t.whatsapp, t.currency)}</span></div>
        <div className="flex justify-between border-t border-gray-200/70 pt-0.5"><span className="font-semibold">Total</span><span className="font-semibold text-gray-900">{money(t.total, t.currency)}</span></div>
      </div>
    ));
  return (
    <div className={card ? 'card p-5' : 'rounded-lg border border-gray-200/70 bg-white/60 p-3'}>
      <p className={`flex items-center gap-1.5 font-semibold text-gray-500 uppercase tracking-wide mb-2 ${card ? 'text-xs' : 'text-[11px]'}`}>
        <Coins size={13}/> {conversationId ? 'Coste de esta conversación' : 'Coste de este cliente'}
      </p>
      <div className="space-y-2">{body}</div>
      <p className="text-[10px] text-gray-400 mt-2">Solo lo ves tú, como administrador.</p>
    </div>
  );
}

/** El mismo dato, en una pastilla para la cabecera del chat: se ve en cualquier tamaño de pantalla. */
export function CostChip({ conversationId }: { conversationId: string }) {
  const path = `/costs/conversation/${conversationId}`;
  const { data } = useQuery<{ ready: boolean; totals: CostTotal[] }>({
    queryKey: ['cost-line', path], queryFn: () => api.get(path).then(r => r.data), retry: false, staleTime: 15000, refetchInterval: 30000,
  });
  if (!data?.ready) return null;
  const t = data.totals ?? [];
  const text = t.length ? t.map(x => money(x.total, x.currency)).join(' + ') : money(0);
  const detail = t.length
    ? t.map(x => `Agente e IA: ${money(x.ai, x.currency)} (${x.ai_calls} consultas) · WhatsApp de pago: ${money(x.whatsapp, x.currency)} (${x.templates})`).join(' — ')
    : 'Todavía no ha generado ningún coste';
  return (
    <span className="flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-medium border bg-gray-50 border-gray-200 text-gray-600 whitespace-nowrap"
      title={`Coste de esta conversación (solo lo ves tú, como administrador). ${detail}`}>
      <Coins size={13}/> {text}
    </span>
  );
}
