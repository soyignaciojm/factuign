import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { Loader2, FileText, RefreshCw, AlertTriangle, CheckCircle2 } from 'lucide-react';

interface MeetStatus {
  state: 'active' | 'pending' | 'off' | 'not_connected' | 'reconnect' | 'enable_api' | 'error';
  detail: string; account: string | null; last_sync: string | null; failed: number;
  last_report: { id: string; title: string; client: string | null; at: string } | null;
}
interface SyncResult { items: { action: string }[]; status: MeetStatus }

const when = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Transcripciones de Google Meet → informes de reunión. Solo se pinta al administrador (el servidor responde 403 a los demás). */
export default function MeetTranscriptsCard() {
  const qc = useQueryClient();
  const [result, setResult] = useState('');
  const { data, isLoading, isError } = useQuery<MeetStatus>({
    queryKey: ['meet-transcripts'], retry: false,
    queryFn: () => api.get('/meet-transcripts/status').then(r => r.data),
  });
  const sync = useMutation({
    mutationFn: () => api.post('/meet-transcripts/sync').then(r => r.data as SyncResult),
    onSuccess: (r) => {
      qc.setQueryData(['meet-transcripts'], r.status);
      qc.invalidateQueries({ queryKey: ['reports-list'] });
      const made = r.items.filter(i => i.action === 'created').length;
      const waiting = r.items.filter(i => i.action === 'waiting').length;
      setResult(made ? `${made === 1 ? 'Un informe nuevo' : `${made} informes nuevos`}.`
        : waiting ? 'Hay una transcripción que Google aún está terminando. Se traerá sola en unos minutos.'
        : r.status.state === 'active' ? 'No hay transcripciones nuevas.' : '');
    },
    onError: () => setResult('No se ha podido consultar. Inténtalo de nuevo.'),
  });

  if (isError) return null;
  if (isLoading || !data) return <div className="rounded-xl border border-gray-100 p-4"><Loader2 className="animate-spin text-gray-300" size={16}/></div>;
  if (data.state === 'not_connected') return null;

  const ok = data.state === 'active' || data.state === 'pending';
  return (
    <div className="rounded-xl border border-gray-100 p-4 space-y-3">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center shrink-0"><FileText size={16} className="text-emerald-600"/></div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-gray-900 text-sm">Transcripciones de Meet</p>
          <p className="text-xs text-gray-500 mt-0.5">
            Al terminar una videollamada con la transcripción encendida, el programa crea el informe de reunión,
            lo asocia al cliente y te avisa por correo. Al cliente no se le envía nada.
          </p>
        </div>
        <button type="button" className="btn-secondary text-xs shrink-0" disabled={sync.isPending} onClick={() => { setResult(''); sync.mutate(); }}>
          {sync.isPending ? <Loader2 size={13} className="animate-spin"/> : <RefreshCw size={13}/>} Buscar ahora
        </button>
      </div>

      {ok && (
        <p className="text-xs text-emerald-700 flex items-center gap-1.5">
          <CheckCircle2 size={13}/> Activo{data.last_sync ? ` · última consulta: ${when(data.last_sync)}` : ' · todavía no se ha consultado'}
        </p>
      )}
      {data.state === 'reconnect' && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2 flex items-start gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5"/>
          <span>Falta dar permiso para leer las reuniones de Meet. Pulsa «Desconectar» y luego «Conectar con Google» aquí arriba, y acepta el permiso nuevo.</span>
        </p>
      )}
      {data.state === 'enable_api' && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2 flex items-start gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5"/>
          <span>Falta activar «Google Meet REST API» en tu proyecto de Google Cloud.{' '}
            <a className="underline" target="_blank" rel="noreferrer" href="https://console.cloud.google.com/apis/library/meet.googleapis.com">Abrir Google Cloud</a>, pulsa «Habilitar» y vuelve a «Buscar ahora».</span>
        </p>
      )}
      {data.state === 'error' && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-100 rounded-lg px-3 py-2 flex items-start gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5"/><span>Google ha devuelto un error: {data.detail || 'sin detalle'}</span>
        </p>
      )}
      {data.state === 'off' && <p className="text-xs text-gray-500">En pausa.</p>}

      {data.last_report && (
        <p className="text-xs text-gray-600">
          Último informe traído: <Link to={`/quotes/report/${data.last_report.id}`} className="underline font-medium">{data.last_report.title}</Link>
          {' · '}{data.last_report.client ?? 'sin cliente asociado'} · {when(data.last_report.at)}
        </p>
      )}
      {data.failed > 0 && <p className="text-xs text-red-600">{data.failed === 1 ? 'Una reunión no se ha podido convertir' : `${data.failed} reuniones no se han podido convertir`} en informe (te llegó un correo).</p>}
      {result && <p className="text-xs text-gray-700">{result}</p>}
      <p className="text-[11px] text-gray-400">Solo llegan las reuniones organizadas con esta cuenta de Google y con la transcripción encendida. El informe aparece entre 10 y 30 minutos después de terminar.</p>
    </div>
  );
}
