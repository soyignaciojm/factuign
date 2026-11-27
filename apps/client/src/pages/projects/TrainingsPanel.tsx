import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/utils';
import { GraduationCap } from 'lucide-react';

interface Row {
  id: string; name: string; status: string; currency: string; start: string | null; modality: string; location: string;
  price: number; capacity: number; enrolled: number; remaining: number | null;
  paid: number; pending: number; invoiced: number; collected: number; profit: number; course: string | null;
}

const MOD: Record<string, string> = { presencial: 'Presencial', online: 'Online', mixta: 'Presencial y online' };

/** Panel de formaciones: de un vistazo, plazas que quedan y cobros de cada formación abierta. */
export default function TrainingsPanel() {
  const { data: rows = [] } = useQuery<Row[]>({
    queryKey: ['projects', 'trainings-overview'],
    queryFn: () => api.get('/projects/trainings-overview').then(r => r.data ?? []),
  });
  if (!rows.length) return null;

  return (
    <section className="mb-5" aria-label="Panel de formaciones">
      <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2 mb-2">
        <GraduationCap size={16} className="text-violet-600"/> Cómo van las formaciones
      </h2>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {rows.map(r => {
          const pct = r.capacity > 0 ? Math.min(100, Math.round((r.enrolled / r.capacity) * 100)) : 0;
          const full = r.remaining === 0;
          const few = r.remaining !== null && !full && r.remaining <= Math.max(2, Math.ceil(r.capacity * 0.2));
          return (
            <Link key={r.id} to={`/projects/${r.id}`} className="card p-4 hover:shadow-md transition-shadow block">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900 truncate">{r.name}</p>
                  <p className="text-xs text-gray-400 mt-0.5 truncate">
                    {[r.start ? formatDate(r.start) : 'Sin fecha', MOD[r.modality] ?? 'Presencial', r.status === 'draft' ? 'Borrador' : null].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className={`font-mono font-bold text-2xl leading-none ${full ? 'text-red-600' : few ? 'text-amber-600' : 'text-gray-900'}`}>
                    {r.remaining === null ? r.enrolled : r.remaining}
                  </p>
                  <p className="text-[11px] text-gray-400 mt-1">{r.remaining === null ? 'inscritos' : full ? 'completa' : r.remaining === 1 ? 'plaza libre' : 'plazas libres'}</p>
                </div>
              </div>
              {r.capacity > 0 && (
                <div className="mt-3">
                  <div className="h-2 bg-gray-100 rounded-full overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${r.enrolled} de ${r.capacity} plazas ocupadas`}>
                    <div className={`h-full ${full ? 'bg-red-400' : few ? 'bg-amber-400' : 'bg-emerald-400'}`} style={{ width: `${pct}%` }}/>
                  </div>
                  <p className="text-xs text-gray-500 mt-1">{r.enrolled} de {r.capacity} plazas ocupadas</p>
                </div>
              )}
              <div className="mt-3 pt-3 border-t border-gray-50 flex items-center justify-between gap-2 text-xs text-gray-500">
                <span>{r.price > 0 ? `${r.paid} ${r.paid === 1 ? 'pagado' : 'pagados'} · ${r.pending} sin pagar` : 'Gratuita'}</span>
                {r.price > 0 && <span className={`font-semibold ${r.profit < 0 ? 'text-red-600' : 'text-emerald-700'}`}>Beneficio neto: {formatCurrency(r.profit, r.currency)}</span>}
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
