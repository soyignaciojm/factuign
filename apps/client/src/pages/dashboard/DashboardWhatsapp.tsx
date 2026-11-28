import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { MessageSquare, UserCheck, MessageCircleWarning, Send, Mail, UserPlus, HelpCircle, Phone } from 'lucide-react';

interface Alert {
  kind: 'call' | 'handoff' | 'unanswered' | 'unread' | 'no_data' | 'failed' | 'lead';
  conversation_id: string | null; who: string; text: string; at: string; link: string;
}
interface Data {
  alerts: Alert[];
  summary: { needs_you: number; unread: number; leads_week: number; no_data: number };
}

const KIND: Record<Alert['kind'], { label: string; icon: any; cls: string }> = {
  call:       { label: 'Llamar por teléfono',                               icon: Phone,                cls: 'bg-violet-50 text-violet-700' },
  handoff:    { label: 'Te toca a ti: el agente lo ha pasado a una persona', icon: UserCheck,            cls: 'bg-red-50 text-red-700' },
  failed:     { label: 'Mensaje no entregado',                              icon: Send,                 cls: 'bg-red-50 text-red-700' },
  unanswered: { label: 'Esperando respuesta',                               icon: MessageCircleWarning, cls: 'bg-amber-50 text-amber-700' },
  unread:     { label: 'Sin leer',                                          icon: Mail,                 cls: 'bg-blue-50 text-blue-700' },
  lead:       { label: 'Lead nuevo',                                        icon: UserPlus,             cls: 'bg-emerald-50 text-emerald-700' },
  no_data:    { label: 'Escribió y no dejó sus datos',                      icon: HelpCircle,           cls: 'bg-gray-100 text-gray-600' },
};

function ago(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ayer' : `hace ${d} días`;
}

export default function DashboardWhatsapp() {
  const { data, isLoading } = useQuery<Data>({
    queryKey: ['dashboard-whatsapp'],
    queryFn: () => api.get('/dashboard/whatsapp').then(r => r.data),
    refetchInterval: 60_000,
  });

  if (isLoading) return <div className="card p-5 h-28 animate-pulse bg-gray-50"/>;
  if (!data) return null;
  const s = data.summary;

  const chips: { n: number; label: string; cls: string }[] = [
    ...((s as any).calls ? [{ n: (s as any).calls, label: (s as any).calls === 1 ? 'llamada por hacer' : 'llamadas por hacer', cls: 'bg-violet-50 text-violet-700' }] : []),
    { n: s.needs_you, label: s.needs_you === 1 ? 'necesita tu respuesta' : 'necesitan tu respuesta', cls: s.needs_you ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-gray-500' },
    { n: s.unread, label: 'sin leer', cls: s.unread ? 'bg-blue-50 text-blue-700' : 'bg-gray-100 text-gray-500' },
    { n: s.leads_week, label: s.leads_week === 1 ? 'lead esta semana' : 'leads esta semana', cls: s.leads_week ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500' },
    { n: s.no_data, label: s.no_data === 1 ? 'escribió sin dejar datos' : 'escribieron sin dejar datos', cls: 'bg-gray-100 text-gray-500' },
  ];

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <MessageSquare size={16} className="text-gray-400"/>
        <h2 className="font-semibold text-gray-900">WhatsApp</h2>
        <span className="text-xs text-gray-400">últimos 7 días</span>
        <div className="flex flex-wrap gap-1.5 ml-auto">
          {chips.map(c => (
            <span key={c.label} className={`text-xs font-semibold px-2.5 py-1 rounded-full ${c.cls}`}>{c.n} {c.label}</span>
          ))}
        </div>
      </div>

      {data.alerts.length === 0 ? (
        <p className="text-sm text-gray-400 py-4 text-center">Todo al día: no hay conversaciones pendientes ni avisos esta semana.</p>
      ) : (
        <ul className="divide-y divide-gray-50">
          {data.alerts.slice(0, 8).map((a, i) => {
            const k = KIND[a.kind];
            const Icon = k.icon;
            return (
              <li key={i}>
                <Link to={a.link} className="flex items-start gap-3 py-2.5 hover:bg-gray-50 -mx-2 px-2 rounded-lg">
                  <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${k.cls}`}><Icon size={15}/></span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-900">
                      <strong className="font-semibold">{a.who}</strong>
                      <span className="text-gray-400"> · {k.label}</span>
                    </p>
                    {a.text && <p className="text-xs text-gray-500 truncate">{a.text}</p>}
                  </div>
                  <span className="text-xs text-gray-400 shrink-0 whitespace-nowrap">{ago(a.at)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {data.alerts.length > 8 && (
        <Link to="/whatsapp" className="block text-xs text-gray-400 mt-2 hover:underline">Ver los {data.alerts.length} avisos en la bandeja</Link>
      )}
    </div>
  );
}
