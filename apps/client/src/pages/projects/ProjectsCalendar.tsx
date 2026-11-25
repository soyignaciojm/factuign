import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';

interface Proj {
  id: string; name: string; status: string;
  start_date?: string | null; end_date?: string | null;
  client?: { name?: string } | null;
  sections?: { name: string; due_date?: string; start_time?: string; end_time?: string; status?: string }[];
  [k: string]: any;
}

const STATUS_BAR: Record<string, string> = {
  draft: 'bg-gray-300 text-gray-800',
  active: 'bg-blue-500 text-white',
  completed: 'bg-emerald-500 text-white',
  cancelled: 'bg-red-300 text-red-900 line-through',
};
const STATUS_NAME: Record<string, string> = { draft: 'Borrador', active: 'Activo', completed: 'Completado', cancelled: 'Cancelado' };
const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

// Todo en UTC para que un día sea siempre el mismo día, sin saltos por el cambio de hora.
const toDay = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d); };
const DAY = 86400000;

// Color fijo por proyecto para distinguir de un vistazo los días sueltos (sesiones) de cada uno.
const PALETTE = ['#2563eb', '#db2777', '#059669', '#d97706', '#7c3aed', '#0891b2', '#dc2626', '#4d7c0f'];

const isoOf = (t: number) => new Date(t).toISOString().slice(0, 10);

export default function ProjectsCalendar() {
  const navigate = useNavigate();
  const now = new Date();
  const [cursor, setCursor] = useState({ y: now.getFullYear(), m: now.getMonth() });

  const { data, isLoading } = useQuery({
    queryKey: ['projects', 'calendar'],
    queryFn: () => api.get('/projects', { params: { limit: 100 } }).then(r => r.data),
  });
  const all: Proj[] = data?.data ?? [];
  // Un color por proyecto, por orden de alta: dos proyectos seguidos nunca comparten color.
  const colorOf = (id: string) => PALETTE[Math.max(0, [...all].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || a.id.localeCompare(b.id)).findIndex(p => p.id === id)) % PALETTE.length];

  // Un proyecto con una sola fecha se pinta como un día; sin ninguna, no entra en el calendario.
  const dated = useMemo(() => all
    .filter(p => p.start_date || p.end_date)
    .map(p => {
      const s = toDay((p.start_date || p.end_date)!); const e = toDay((p.end_date || p.start_date)!);
      return { ...p, s: Math.min(s, e), e: Math.max(s, e) };
    })
    .sort((a, b) => a.s - b.s || a.e - b.e), [all]);
  const undated = all.filter(p => !p.start_date && !p.end_date && !(p.sections ?? []).some(x => x.due_date) && p.status !== 'cancelled' && p.status !== 'completed');

  // Semanas (lunes a domingo) que cubren el mes visible.
  const weeks = useMemo(() => {
    const first = Date.UTC(cursor.y, cursor.m, 1);
    const last = Date.UTC(cursor.y, cursor.m + 1, 0);
    const start = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY;
    const out: number[][] = [];
    for (let t = start; t <= last; t += 7 * DAY) out.push(Array.from({ length: 7 }, (_, i) => t + i * DAY));
    return out;
  }, [cursor]);

  const todayT = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const monthName = new Date(Date.UTC(cursor.y, cursor.m, 1)).toLocaleDateString('es-ES', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const move = (delta: number) => setCursor(c => { const d = new Date(Date.UTC(c.y, c.m + delta, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });

  // Fases/sesiones con fecha, por día, ordenadas por hora. `clash` = se pisa de verdad con otra de otro proyecto.
  const phasesByDay = useMemo(() => {
    type Item = { project: Proj; name: string; done: boolean; start: string; end: string; clash: boolean };
    const map = new Map<string, Item[]>();
    for (const p of all) for (const s of p.sections ?? []) {
      if (!s.due_date) continue;
      const k = s.due_date.slice(0, 10);
      map.set(k, [...(map.get(k) ?? []), {
        project: p, name: s.name, done: s.status === 'completed' || s.status === 'done',
        start: (s.start_time ?? '').slice(0, 5), end: (s.end_time ?? '').slice(0, 5), clash: false,
      }]);
    }
    for (const items of map.values()) {
      items.sort((a, b) => (a.start || '99:99').localeCompare(b.start || '99:99'));
      for (const a of items) for (const b of items) {
        if (a === b || a.project.id === b.project.id || !a.start || !b.start) continue;
        // Sin hora de fin se supone una hora de duración.
        const endOf = (x: Item) => x.end || `${String(Math.min(23, Number(x.start.slice(0, 2)) + 1)).padStart(2, '0')}:${x.start.slice(3)}`;
        if (a.start < endOf(b) && b.start < endOf(a)) a.clash = true;
      }
    }
    return map;
  }, [all]);

  if (isLoading) return <div className="card p-8 flex justify-center"><Loader2 className="animate-spin text-gray-300" size={22}/></div>;

  return (
    <div className="space-y-4">
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
          <div className="flex items-center gap-1">
            <button onClick={() => move(-1)} className="btn-ghost px-2 py-1.5" aria-label="Mes anterior"><ChevronLeft size={16}/></button>
            <button onClick={() => move(1)} className="btn-ghost px-2 py-1.5" aria-label="Mes siguiente"><ChevronRight size={16}/></button>
            <h2 className="font-semibold text-gray-900 capitalize ml-2">{monthName}</h2>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden md:flex items-center gap-3 text-xs text-gray-500">
              {(['active', 'draft', 'completed'] as const).map(s => (
                <span key={s} className="inline-flex items-center gap-1.5">
                  <span className={`w-3 h-3 rounded ${STATUS_BAR[s].split(' ')[0]}`}/> {STATUS_NAME[s]}
                </span>
              ))}
            </div>
            <button onClick={() => setCursor({ y: now.getFullYear(), m: now.getMonth() })} className="btn-ghost text-xs py-1.5 px-3">Hoy</button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="min-w-[720px]">
            <div className="grid grid-cols-7 border-b border-gray-100">
              {WEEKDAYS.map(d => <div key={d} className="px-2 py-2 text-xs font-semibold text-gray-400 uppercase">{d}</div>)}
            </div>

            {weeks.map(week => {
              const ws = week[0], we = week[6];
              // Barras de la semana, apiladas en filas sin solaparse.
              const rows: { p: (typeof dated)[number]; from: number; to: number }[][] = [];
              for (const p of dated) {
                if (p.e < ws || p.s > we) continue;
                const seg = { p, from: Math.round((Math.max(p.s, ws) - ws) / DAY), to: Math.round((Math.min(p.e, we) - ws) / DAY) };
                let row = rows.find(r => r.every(x => x.to < seg.from || x.from > seg.to));
                if (!row) { row = []; rows.push(row); }
                row.push(seg);
              }
              return (
                <div key={ws} className="relative border-b border-gray-100 last:border-b-0">
                  <div className="grid grid-cols-7">
                    {week.map(t => {
                      const inMonth = new Date(t).getUTCMonth() === cursor.m;
                      const phases = phasesByDay.get(isoOf(t)) ?? [];
                      const shown = phases.slice(0, 4);
                      return (
                        <div key={t} className={`border-r border-gray-50 last:border-r-0 px-1.5 pt-1.5 pb-1.5 min-w-0 ${inMonth ? '' : 'bg-gray-50/60'}`}
                          style={{ minHeight: 64 }}>
                          <span className={`inline-flex items-center justify-center text-xs w-6 h-6 rounded-full ${t === todayT ? 'text-white font-bold' : inMonth ? 'text-gray-700' : 'text-gray-300'}`}
                            style={t === todayT ? { background: 'var(--primary)' } : undefined}>
                            {new Date(t).getUTCDate()}
                          </span>
                          {/* Hueco que ocupan las barras de esta semana */}
                          <div style={{ height: rows.length * 26 + (rows.length ? 6 : 0) }}/>
                          <div className="space-y-1">
                            {shown.map((f, i) => (
                              <button key={i} type="button" onClick={() => navigate(`/projects/${f.project.id}`)}
                                title={`${f.project.name}${f.project.client?.name ? ` · ${f.project.client.name}` : ''}\n${f.name}${f.start ? ` · ${f.start}${f.end ? `–${f.end}` : ''}` : ' · sin hora'}${f.done ? ' (hecha)' : ''}${f.clash ? '\nSe pisa con otra sesión' : ''}`}
                                className={`block w-full text-left text-[11px] leading-tight rounded px-1.5 py-1 border-l-[3px] hover:brightness-95 ${f.done ? 'opacity-60 line-through' : ''} ${f.clash ? 'ring-2 ring-red-400' : ''}`}
                                style={{ borderLeftColor: colorOf(f.project.id), background: `${colorOf(f.project.id)}1f`, color: '#1f2937' }}>
                                <strong className="block font-semibold truncate">{f.project.name}</strong>
                                <span className="block truncate text-gray-600">
                                  {f.start ? <span className="font-mono font-semibold text-gray-800">{f.start}{f.end ? `–${f.end}` : ''} </span> : null}{f.name}
                                </span>
                              </button>
                            ))}
                            {phases.length > shown.length && (
                              <p className="text-[11px] text-gray-400 px-1" title={phases.slice(shown.length).map(f => `${f.project.name} · ${f.name}`).join('\n')}>
                                +{phases.length - shown.length} más
                              </p>
                            )}
                            {phases.some(f => f.clash) ? (
                              <p className="text-[10px] font-bold text-red-600 px-1">Se pisan los horarios</p>
                            ) : new Set(phases.map(f => f.project.id)).size > 1 && phases.some(f => !f.start) ? (
                              <p className="text-[10px] font-semibold text-amber-600 px-1">Mismo día: falta alguna hora</p>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="absolute inset-x-0 top-9 grid grid-cols-7 gap-y-1 pointer-events-none">
                    {rows.map((row, ri) => row.map(seg => {
                      const startsHere = seg.p.s >= ws, endsHere = seg.p.e <= we;
                      return (
                        <button key={`${seg.p.id}-${ri}`} type="button" onClick={() => navigate(`/projects/${seg.p.id}`)}
                          title={`${seg.p.name}${seg.p.client?.name ? ` · ${seg.p.client.name}` : ''}\n${isoOf(seg.p.s).split('-').reverse().join('/')} → ${isoOf(seg.p.e).split('-').reverse().join('/')} · ${STATUS_NAME[seg.p.status] ?? seg.p.status}`}
                          className={`pointer-events-auto h-[22px] text-xs font-medium truncate px-2 text-left hover:brightness-95 ${STATUS_BAR[seg.p.status] ?? STATUS_BAR.draft} ${startsHere ? 'rounded-l-md ml-1' : ''} ${endsHere ? 'rounded-r-md mr-1' : ''}`}
                          style={{ gridColumn: `${seg.from + 1} / ${seg.to + 2}`, gridRow: ri + 1 }}>
                          {startsHere ? '▸ ' : ''}{seg.p.name}{endsHere ? ' ■' : ''}
                        </button>
                      );
                    }))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <p className="text-xs text-gray-400">
        La barra va del inicio (▸) al fin (■) del proyecto. Las fichas de color son días sueltos: las fases o sesiones con fecha y hora, un color por proyecto. Si dos de proyectos distintos se solapan en horario, se marcan en rojo. Pulsa cualquiera para abrir el proyecto.
      </p>

      {dated.length === 0 && phasesByDay.size === 0 && (
        <div className="card p-6 text-sm text-gray-500 text-center">
          Ningún proyecto tiene fechas todavía. Pon fecha de inicio y de fin al proyecto, o una fecha a cada fase si son días sueltos.
        </div>
      )}

      {undated.length > 0 && (
        <div className="card p-4">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Proyectos abiertos sin fechas ({undated.length})</p>
          <div className="flex flex-wrap gap-2">
            {undated.map(p => (
              <button key={p.id} type="button" onClick={() => navigate(`/projects/${p.id}`)}
                className="text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-full px-3 py-1">
                {p.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
