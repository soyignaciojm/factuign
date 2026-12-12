import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { FileText, Sparkles, Trash2, Users, CalendarDays, Video } from 'lucide-react';

export default function ReportsListPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['reports-list'],
    queryFn: () => api.get('/reports?limit=100').then(r => r.data),
  });

  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/reports/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['reports-list'] }),
  });

  const reports: any[] = (data?.data ?? []).filter((r: any) => r.full_analysis?.kind === 'meeting');

  return (
    <div className="p-6">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Informes de reunión</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Pega la transcripción de una videollamada y obtén el informe: datos clave, ejecución, qué aporta cada uno y próximas fechas.
          </p>
        </div>
        <button className="btn-primary" onClick={() => navigate('/quotes/report')}>
          <Sparkles size={16}/> Nuevo informe
        </button>
      </div>

      {isLoading ? (
        <div className="card p-8 text-center text-gray-400 text-sm">Cargando…</div>
      ) : reports.length === 0 ? (
        <div className="card p-12 text-center">
          <FileText size={40} className="mx-auto text-gray-200 mb-3"/>
          <p className="text-gray-500 text-sm">Todavía no hay informes.</p>
          <p className="text-gray-400 text-sm mt-1">Pulsa «Nuevo informe» y pega la transcripción de tu última reunión.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {reports.map(r => {
            const a = r.full_analysis;
            const tasks = (a.responsibilities ?? []).reduce((n: number, p: any) => n + (p.tasks?.length ?? 0), 0);
            return (
              <div key={r.id} className="card p-4 flex items-start gap-4 hover:shadow-md transition-shadow">
                <button type="button" onClick={() => navigate(`/quotes/report/${r.id}`)} className="flex-1 min-w-0 text-left">
                  <p className="font-semibold text-gray-900 truncate">{a.title || 'Reunión sin título'}</p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {[/^\d{4}-\d{2}-\d{2}$/.test(a.meeting_date ?? '') ? formatDate(a.meeting_date) : `Creado el ${formatDate(r.created_at)}`, r.client?.name].filter(Boolean).join(' · ')}
                  </p>
                  <p className="text-sm text-gray-600 mt-2 line-clamp-2">{a.summary}</p>
                  <p className="text-xs text-gray-400 mt-2 flex flex-wrap gap-x-4 gap-y-1">
                    {a.meet?.auto && <span className="inline-flex items-center gap-1 text-emerald-700"><Video size={12}/> De Meet</span>}
                    {a.meet?.auto && !r.client && <span className="text-amber-600">Sin cliente: asócialo</span>}
                    <span className="inline-flex items-center gap-1"><Users size={12}/> {(a.participants ?? []).length} participantes</span>
                    <span>{tasks} {tasks === 1 ? 'tarea asignada' : 'tareas asignadas'}</span>
                    <span className="inline-flex items-center gap-1"><CalendarDays size={12}/> {(a.next_dates ?? []).length} fechas</span>
                  </p>
                </button>
                <button type="button" disabled={del.isPending} aria-label="Eliminar informe"
                  onClick={() => window.confirm(`¿Eliminar el informe «${a.title}»? No se puede deshacer.`) && del.mutate(r.id)}
                  className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded shrink-0">
                  <Trash2 size={15}/>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
