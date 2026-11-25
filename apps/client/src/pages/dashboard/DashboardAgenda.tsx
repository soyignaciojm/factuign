import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { FolderOpen, CalendarClock, AlertTriangle, Flag, Presentation, ClipboardCheck, Users } from 'lucide-react';

interface Item {
  kind: 'delivery' | 'session' | 'meeting_date' | 'task';
  date: string; days: number; time: string; title: string; context: string; client: string; link: string;
}
interface OpenProject {
  id: string; name: string; status: string; client: string;
  start_date: string | null; end_date: string | null; days_left: number | null;
  sections_total: number; sections_done: number;
  next: { name: string; date: string; time: string } | null;
}
interface Agenda {
  today: string; projects: OpenProject[]; overdue: Item[]; upcoming: Item[];
  counts: { active: number; draft: number };
}

const KIND: Record<Item['kind'], { label: string; icon: any; cls: string }> = {
  delivery:     { label: 'Entrega',  icon: Flag,           cls: 'bg-red-50 text-red-700' },
  session:      { label: 'Sesión',   icon: Presentation,   cls: 'bg-blue-50 text-blue-700' },
  meeting_date: { label: 'Reunión',  icon: Users,          cls: 'bg-violet-50 text-violet-700' },
  task:         { label: 'Tarea',    icon: ClipboardCheck, cls: 'bg-amber-50 text-amber-700' },
};

const day = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('es-ES', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
};
const when = (n: number) => n === 0 ? 'Hoy' : n === 1 ? 'Mañana' : n > 1 ? `En ${n} días` : n === -1 ? 'Ayer' : `Hace ${-n} días`;

function Row({ item, late }: { item: Item; late?: boolean }) {
  const k = KIND[item.kind];
  const Icon = k.icon;
  return (
    <li>
      <Link to={item.link} className="flex items-start gap-3 py-2.5 hover:bg-gray-50 -mx-2 px-2 rounded-lg">
        <div className="w-24 shrink-0">
          <p className={`text-sm font-semibold ${late ? 'text-red-600' : item.days <= 1 ? 'text-amber-700' : 'text-gray-900'}`}>{when(item.days)}</p>
          <p className="text-xs text-gray-400 capitalize">{day(item.date)}</p>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm text-gray-900">
            {item.time && <span className="font-mono font-semibold mr-1.5">{item.time}</span>}
            {item.title}
          </p>
          <p className="text-xs text-gray-400 truncate">{[item.context, item.client].filter(Boolean).join(' · ')}</p>
        </div>
        <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${k.cls}`}>
          <Icon size={11}/> {k.label}
        </span>
      </Link>
    </li>
  );
}

export default function DashboardAgenda() {
  const { data, isLoading } = useQuery<Agenda>({
    queryKey: ['dashboard-agenda'],
    queryFn: () => api.get('/dashboard/agenda').then(r => r.data),
  });

  if (isLoading) return <div className="card p-5 h-40 animate-pulse bg-gray-50"/>;
  if (!data) return null;

  const thisWeek = data.upcoming.filter(i => i.days <= 7);
  const later = data.upcoming.filter(i => i.days > 7);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* Qué viene */}
      <div className="card p-5 lg:col-span-2">
        <div className="flex items-center gap-2 mb-3">
          <CalendarClock size={16} className="text-gray-400"/>
          <h2 className="font-semibold text-gray-900">A tener en cuenta</h2>
          <span className="text-xs text-gray-400">próximos 30 días</span>
          <Link to="/projects" className="text-xs font-semibold ml-auto hover:underline" style={{ color: 'var(--primary)' }}>Ver calendario</Link>
        </div>

        {data.overdue.length > 0 && (
          <div className="rounded-xl border border-red-100 bg-red-50/50 px-3 py-1 mb-3">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-red-600 pt-2">
              <AlertTriangle size={12}/> Con retraso ({data.overdue.length})
            </p>
            <ul className="divide-y divide-red-100/60">{data.overdue.map((i, n) => <Row key={n} item={i} late/>)}</ul>
          </div>
        )}

        {data.upcoming.length === 0 && data.overdue.length === 0 ? (
          <p className="text-sm text-gray-400 py-6 text-center">
            Nada con fecha en los próximos 30 días. Pon fechas a tus proyectos y sesiones, o genera un informe de reunión, y aparecerán aquí.
          </p>
        ) : (
          <>
            {thisWeek.length > 0 && (
              <>
                <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mt-1">Esta semana</p>
                <ul className="divide-y divide-gray-50">{thisWeek.map((i, n) => <Row key={n} item={i}/>)}</ul>
              </>
            )}
            {later.length > 0 && (
              <>
                <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mt-3">Más adelante</p>
                <ul className="divide-y divide-gray-50">{later.slice(0, 8).map((i, n) => <Row key={n} item={i}/>)}</ul>
                {later.length > 8 && <p className="text-xs text-gray-400 mt-1">y {later.length - 8} más en el calendario.</p>}
              </>
            )}
          </>
        )}
      </div>

      {/* Proyectos abiertos */}
      <div className="card p-5">
        <div className="flex items-center gap-2 mb-3">
          <FolderOpen size={16} className="text-gray-400"/>
          <h2 className="font-semibold text-gray-900">Proyectos abiertos</h2>
        </div>
        <p className="text-xs text-gray-400 -mt-2 mb-3">{data.counts.active} activos · {data.counts.draft} en borrador</p>
        {data.projects.length === 0 ? (
          <p className="text-sm text-gray-400 py-6 text-center">No hay proyectos abiertos.</p>
        ) : (
          <ul className="space-y-3">
            {data.projects.slice(0, 6).map(p => {
              const pct = p.sections_total ? Math.round(p.sections_done / p.sections_total * 100) : 0;
              return (
                <li key={p.id}>
                  <Link to={`/projects/${p.id}`} className="block hover:bg-gray-50 -mx-2 px-2 py-1.5 rounded-lg">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-gray-900 truncate">{p.name}</p>
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${p.status === 'active' ? 'bg-blue-50 text-blue-700' : 'bg-gray-100 text-gray-600'}`}>
                        {p.status === 'active' ? 'Activo' : 'Borrador'}
                      </span>
                    </div>
                    {p.client && <p className="text-xs text-gray-400 truncate">{p.client}</p>}
                    {p.sections_total > 0 && (
                      <div className="flex items-center gap-2 mt-1.5">
                        <div className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'var(--primary)' }}/>
                        </div>
                        <span className="text-[11px] text-gray-500 shrink-0">{p.sections_done}/{p.sections_total}</span>
                      </div>
                    )}
                    <p className="text-xs mt-1">
                      {p.days_left != null ? (
                        <span className={p.days_left < 0 ? 'text-red-600 font-semibold' : p.days_left <= 7 ? 'text-amber-700 font-semibold' : 'text-gray-500'}>
                          {p.days_left < 0 ? `Entrega vencida hace ${-p.days_left} días` : p.days_left === 0 ? 'Se entrega hoy' : `Entrega en ${p.days_left} días`}
                        </span>
                      ) : p.next ? (
                        <span className="text-gray-500">Siguiente: {p.next.name.trim()} · {day(p.next.date)}{p.next.time ? ` ${p.next.time}` : ''}</span>
                      ) : (
                        <span className="text-gray-400">Sin fechas</span>
                      )}
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {data.projects.length > 6 && <Link to="/projects" className="block text-xs text-gray-400 mt-3 hover:underline">Ver los {data.projects.length} proyectos</Link>}
      </div>
    </div>
  );
}
