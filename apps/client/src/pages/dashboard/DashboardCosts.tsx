import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Coins, Bot, Globe, Mail, FileText, Megaphone, Radar, BookOpen, MessageSquare, Send, Wallet, ArrowRight } from 'lucide-react';
import { money, type CostTotal } from '@/pages/costs/CostLine';

export interface ChannelCost { channel: string; currency: string; amount: number; count: number }
export interface CostsExtra {
  by_channel: ChannelCost[];
  messages: { whatsapp_sent: number; agent: number; manual: number; templates: number; web: number; received: number } | null;
  ycloud: { amount: number; currency: string } | null;
  prospecting?: { search: number; searches: number; scoring: number; scoring_calls: number; emails: number; emails_calls: number; total: number; currency: string; detailed?: boolean };
}
interface Data extends CostsExtra { ready: boolean; totals: CostTotal[]; ai_per_conversation: number; conversations_with_ai: number }

/** Cada canal, dicho en llano, y qué se cuenta en él. */
export const CHANNELS: Record<string, { label: string; unit: string; Icon: any }> = {
  whatsapp: { label: 'Agente en WhatsApp', unit: 'consultas a la IA', Icon: Bot },
  web: { label: 'Agente en el chat de la web', unit: 'consultas a la IA', Icon: Globe },
  correos: { label: 'Correos (borradores y comprobar si piden información)', unit: 'usos', Icon: Mail },
  informes: { label: 'Informes de reunión', unit: 'informes', Icon: FileText },
  campanas: { label: 'Análisis de campañas', unit: 'análisis', Icon: Megaphone },
  prospeccion: { label: 'Prospección (buscar, puntuar y crear correos)', unit: 'usos', Icon: Radar },
  conocimiento: { label: 'Base de conocimiento', unit: 'búsquedas', Icon: BookOpen },
  plantillas: { label: 'Plantillas y mensajes de pago (YCloud)', unit: 'mensajes cobrados', Icon: MessageSquare },
};
const ALWAYS = ['whatsapp', 'correos', 'informes', 'plantillas'];

/** Filas por canal; los cuatro principales salen siempre, aunque estén a cero. */
export function channelRows(list: ChannelCost[]): ChannelCost[] {
  const rows = [...list];
  for (const c of ALWAYS) if (!rows.some(r => r.channel === c)) rows.push({ channel: c, currency: 'USD', amount: 0, count: 0 });
  const order = Object.keys(CHANNELS);
  return rows.sort((a, b) => order.indexOf(a.channel) - order.indexOf(b.channel));
}

/**
 * Costes del mes en el Dashboard. Solo lo ve el administrador: a los demás el servidor responde 403 y no se pinta.
 */
export default function DashboardCosts() {
  const { data } = useQuery<Data>({
    queryKey: ['dashboard-costs'], queryFn: () => api.get('/costs/summary').then(r => r.data), retry: false, refetchInterval: 120000,
  });
  if (!data?.ready) return null;
  const usd = data.totals.find(t => t.currency === 'USD');
  const paid = data.by_channel.filter(c => c.channel === 'plantillas');
  const m = data.messages;

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
        <div>
          <h2 className="text-sm font-semibold text-gray-700 flex items-center gap-2"><Coins size={16}/> Costes de este mes</h2>
          <p className="text-xs text-gray-400 mt-0.5">Solo lo ves tú, como administrador.</p>
        </div>
        <Link to="/costes" className="text-xs font-medium flex items-center gap-1 hover:underline" style={{ color: 'var(--primary)' }}>Ver el detalle <ArrowRight size={13}/></Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div className="rounded-lg bg-gray-50/80 p-3">
          <p className="text-[11px] font-semibold text-gray-400 uppercase">Inteligencia artificial</p>
          <p className="text-lg font-bold text-gray-900" style={{ fontFamily: 'DM Mono, monospace' }}>{money(usd?.ai ?? 0, 'USD')}</p>
          <p className="text-[11px] text-gray-500">{usd?.ai_calls ?? 0} consultas</p>
        </div>
        <div className="rounded-lg bg-gray-50/80 p-3">
          <p className="text-[11px] font-semibold text-gray-400 uppercase">Cobrado por YCloud</p>
          <p className="text-lg font-bold text-gray-900" style={{ fontFamily: 'DM Mono, monospace' }}>{paid.length ? paid.map(p => money(p.amount, p.currency)).join(' + ') : money(0, 'USD')}</p>
          <p className="text-[11px] text-gray-500">{paid.reduce((s, p) => s + p.count, 0)} mensajes de pago</p>
        </div>
        <div className="rounded-lg bg-gray-50/80 p-3">
          <p className="text-[11px] font-semibold text-gray-400 uppercase">IA por conversación</p>
          <p className="text-lg font-bold text-gray-900" style={{ fontFamily: 'DM Mono, monospace' }}>{money(data.ai_per_conversation, 'USD')}</p>
          <p className="text-[11px] text-gray-500">media de {data.conversations_with_ai}</p>
        </div>
        <div className="rounded-lg bg-gray-50/80 p-3">
          <p className="text-[11px] font-semibold text-gray-400 uppercase flex items-center gap-1"><Wallet size={11}/> Saldo en YCloud</p>
          <p className="text-lg font-bold text-gray-900" style={{ fontFamily: 'DM Mono, monospace' }}>{data.ycloud ? money(data.ycloud.amount, data.ycloud.currency) : '—'}</p>
          <p className="text-[11px] text-gray-500">{data.ycloud ? 'crédito disponible' : 'no se ha podido consultar'}</p>
          <a href="https://www.ycloud.com/console/#/app/billing/buyCredits" target="_blank" rel="noreferrer" className="text-[11px] font-semibold hover:underline" style={{ color: 'var(--primary)' }}>Añadir crédito en YCloud</a>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-4">
        <div>
          <p className="text-[11px] font-semibold text-gray-400 uppercase mb-1.5">Por canal</p>
          <ul className="divide-y divide-gray-100">
            {channelRows(data.by_channel).map(c => {
              const def = CHANNELS[c.channel] ?? { label: c.channel, unit: 'usos', Icon: Coins };
              return (
                <li key={`${c.channel}|${c.currency}`} className="flex items-center gap-2.5 py-1.5 text-sm">
                  <def.Icon size={15} className="text-gray-400 flex-shrink-0"/>
                  <span className="flex-1 min-w-0 text-gray-700 truncate">{def.label}</span>
                  <span className="text-xs text-gray-400 whitespace-nowrap">{c.count} {def.unit}</span>
                  <span className="w-20 text-right font-medium text-gray-900">{money(c.amount, c.currency)}</span>
                </li>
              );
            })}
          </ul>
        </div>
        <div>
          <p className="text-[11px] font-semibold text-gray-400 uppercase mb-1.5">Mensajes enviados</p>
          {m ? (
            <ul className="divide-y divide-gray-100 text-sm">
              <li className="flex items-center gap-2.5 py-1.5"><Send size={15} className="text-gray-400"/><span className="flex-1 text-gray-700 font-medium">Por WhatsApp, en total</span><span className="font-semibold text-gray-900">{m.whatsapp_sent}</span></li>
              <li className="flex items-center gap-2.5 py-1.5 pl-6"><span className="flex-1 text-gray-600">Respuestas del agente</span><span className="text-gray-800">{m.agent}</span></li>
              <li className="flex items-center gap-2.5 py-1.5 pl-6"><span className="flex-1 text-gray-600">Escritos a mano o automáticos</span><span className="text-gray-800">{m.manual}</span></li>
              <li className="flex items-center gap-2.5 py-1.5 pl-6"><span className="flex-1 text-gray-600">Plantillas</span><span className="text-gray-800">{m.templates}</span></li>
              <li className="flex items-center gap-2.5 py-1.5"><Globe size={15} className="text-gray-400"/><span className="flex-1 text-gray-700">En el chat de la web</span><span className="text-gray-800">{m.web}</span></li>
              <li className="flex items-center gap-2.5 py-1.5"><MessageSquare size={15} className="text-gray-400"/><span className="flex-1 text-gray-700">Recibidos de clientes</span><span className="text-gray-800">{m.received}</span></li>
            </ul>
          ) : <p className="text-xs text-gray-400">No se han podido contar.</p>}
          <p className="text-[11px] text-gray-400 mt-2">
            «Cobrado por YCloud» es lo que YCloud comunica que cobra por cada mensaje entregado; los que marca como gratuitos (hasta ahora, las respuestas dentro de las 24 horas) no suman. No incluye la cuota de tu plan de YCloud, si la tienes. Enviar correos no tiene coste por mensaje.
          </p>
        </div>
      </div>
    </div>
  );
}
