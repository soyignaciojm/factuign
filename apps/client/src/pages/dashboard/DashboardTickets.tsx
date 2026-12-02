import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { LifeBuoy } from 'lucide-react';

interface Pending { ready: boolean; open: { id: string; number: number; subject: string; client_id: string; client: string; last: string; at: string }[]; waiting_client: number; }

function ago(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} d`;
}

/** Avisos de tickets: los que un cliente ha escrito y esperan tu respuesta. */
export default function DashboardTickets() {
  const { data } = useQuery<Pending>({ queryKey: ['tickets-pending'], queryFn: () => api.get('/tickets/pending').then(r => r.data), refetchInterval: 60000 });
  if (!data?.ready || (data.open.length === 0 && data.waiting_client === 0)) return null;
  return (
    <section className="card p-5" aria-label="Tickets de clientes">
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <LifeBuoy size={16} className="text-sky-500"/>
        <h2 className="font-semibold text-gray-900">Tickets</h2>
        {data.open.length > 0 && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">{data.open.length} {data.open.length === 1 ? 'espera' : 'esperan'} tu respuesta</span>}
        {data.waiting_client > 0 && <span className="text-xs text-gray-400 ml-auto">{data.waiting_client} respondido{data.waiting_client === 1 ? '' : 's'}, a la espera del cliente</span>}
      </div>
      {data.open.length === 0 ? <p className="text-sm text-gray-400">No hay ninguno pendiente de tu respuesta.</p> : (
        <ul className="divide-y divide-gray-50">
          {data.open.map(t => (
            <li key={t.id}>
              <Link to={`/clients/${t.client_id}?ticket=${t.id}`} className="flex items-start gap-3 py-2.5 hover:bg-gray-50 rounded-xl px-2 -mx-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-gray-900 truncate"><span className="font-mono text-gray-400 mr-2">#{t.number}</span>{t.client} · {t.subject}</span>
                  <span className="block text-xs text-gray-500 truncate">{t.last}</span>
                </span>
                <span className="text-xs text-gray-400 shrink-0">{ago(t.at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
