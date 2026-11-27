import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Loader2, Save, CalendarClock, Check, Copy, ExternalLink, Link2, Unlink, ChevronDown } from 'lucide-react';

interface GcalStatus { credentials_configured: boolean; connected: boolean; email: string | null; redirect_uri: string; }
interface Availability { timezone: string; slot_minutes: number; hours: Record<string, [string, string] | undefined>; }

const DAYS: { key: string; label: string }[] = [
  { key: 'mon', label: 'Lunes' }, { key: 'tue', label: 'Martes' }, { key: 'wed', label: 'Miércoles' },
  { key: 'thu', label: 'Jueves' }, { key: 'fri', label: 'Viernes' }, { key: 'sat', label: 'Sábado' }, { key: 'sun', label: 'Domingo' },
];

function CredentialsInstructions({ redirectUri }: { redirectUri: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-xl bg-gray-50 border border-gray-100 p-4 text-sm text-gray-600 space-y-2">
      <p className="font-medium text-gray-800">Cómo obtener las credenciales de Google:</p>
      <ol className="list-decimal ml-4 space-y-1 text-xs">
        <li>Entra en <a href="https://console.cloud.google.com/" target="_blank" rel="noreferrer" className="text-blue-600 underline">Google Cloud Console</a> y crea (o elige) un proyecto.</li>
        <li>En "APIs y servicios" → "Biblioteca", activa la <strong>Google Calendar API</strong>.</li>
        <li>En "APIs y servicios" → "Pantalla de consentimiento OAuth", configúrala (tipo Externo) y añade tu cuenta como usuario de prueba.</li>
        <li>En "Credenciales" → "Crear credenciales" → "ID de cliente de OAuth" → tipo <strong>Aplicación web</strong>.</li>
        <li>En "URIs de redirección autorizados" pega exactamente esta URL:</li>
      </ol>
      <div className="flex items-center gap-2 p-2 rounded-lg bg-white border border-gray-200">
        <code className="text-xs flex-1 break-all">{redirectUri}</code>
        <button onClick={() => { navigator.clipboard.writeText(redirectUri); setCopied(true); }} className="p-1 text-gray-400 hover:text-gray-600">
          {copied ? <Check size={13} className="text-green-500"/> : <Copy size={13}/>}
        </button>
      </div>
      <p className="text-xs">Copia el <strong>Client ID</strong> y el <strong>Client Secret</strong> que te da Google y pégalos abajo.</p>
    </div>
  );
}

export default function AgendaSection() {
  const qc = useQueryClient();
  const [showInstructions, setShowInstructions] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [availability, setAvailability] = useState<Availability | null>(null);

  const { data: status, isLoading } = useQuery<GcalStatus>({
    queryKey: ['gcal-status'],
    queryFn: () => api.get('/google-calendar/status').then(r => r.data),
  });
  const { data: avail } = useQuery<Availability>({
    queryKey: ['gcal-availability'],
    queryFn: () => api.get('/google-calendar/availability').then(r => r.data),
  });
  useEffect(() => { if (avail && !availability) setAvailability(avail); }, [avail]);

  const saveCreds = useMutation({
    mutationFn: () => api.post('/admin/config/google-calendar', { client_id: clientId, client_secret: clientSecret }).then(r => r.data),
    onSuccess: () => { setClientSecret(''); qc.invalidateQueries({ queryKey: ['gcal-status'] }); },
  });
  const saveAvail = useMutation({
    mutationFn: () => api.put('/google-calendar/availability', availability).then(r => r.data),
    onSuccess: (d) => { setAvailability(d); qc.invalidateQueries({ queryKey: ['gcal-availability'] }); },
  });
  const disconnect = useMutation({
    mutationFn: () => api.delete('/google-calendar/disconnect'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['gcal-status'] }),
  });

  const [connectError, setConnectError] = useState('');
  const connect = async () => {
    setConnectError('');
    try {
      const { data } = await api.get('/google-calendar/auth-url');
      // En la misma pestaña: Google devuelve aquí al terminar y no depende de que el navegador permita ventanas emergentes.
      window.location.href = data.url;
    } catch (e: any) {
      const m = e?.response?.data?.message;
      setConnectError(Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido iniciar la conexión con Google.'));
    }
  };

  if (isLoading || !status) return <div className="card p-6"><Loader2 className="animate-spin text-gray-300" size={20}/></div>;

  const setHours = (key: string, idx: 0 | 1, val: string) => {
    if (!availability) return;
    const cur = availability.hours[key] ?? ['09:00', '18:00'];
    const next: [string, string] = idx === 0 ? [val, cur[1]] : [cur[0], val];
    setAvailability({ ...availability, hours: { ...availability.hours, [key]: next } });
  };
  const toggleDay = (key: string) => {
    if (!availability) return;
    const h = { ...availability.hours };
    if (h[key]) delete h[key]; else h[key] = ['09:00', '18:00'];
    setAvailability({ ...availability, hours: h });
  };

  return (
    <div className="card p-6 space-y-5">
      <div className="border-b border-gray-100 pb-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center shrink-0"><CalendarClock size={16} className="text-blue-600"/></div>
        <div>
          <h3 className="font-semibold text-gray-900">Agenda — Google Calendar</h3>
          <p className="text-sm text-gray-500 mt-0.5">Permite que el agente IA reserve citas en tu Google Calendar y envíe confirmaciones y recordatorios.</p>
        </div>
      </div>

      {/* Estado de conexión */}
      <div className="flex items-center justify-between p-3 rounded-xl border border-gray-100 bg-gray-50">
        <div className="text-sm">
          {status.connected
            ? <span className="text-emerald-700 font-medium flex items-center gap-1.5"><Check size={14}/> Conectado{status.email ? `: ${status.email}` : ''}</span>
            : <span className="text-gray-500">Sin conectar</span>}
        </div>
        {status.connected ? (
          <button onClick={() => confirm('¿Desconectar Google Calendar?') && disconnect.mutate()} className="btn-ghost text-sm text-red-500"><Unlink size={13}/> Desconectar</button>
        ) : (
          <button onClick={connect} disabled={!status.credentials_configured} className="btn-primary text-sm disabled:opacity-40" title={status.credentials_configured ? '' : 'Configura primero las credenciales'}>
            <Link2 size={13}/> Conectar Google Calendar
          </button>
        )}
      </div>

      {connectError && <p className="text-sm text-red-600">{connectError}</p>}
      {!status.connected && !status.credentials_configured && (
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2.5">
          El botón «Conectar» está desactivado porque falta un paso previo: crear las credenciales en Google y guardarlas aquí abajo.
          Solo se hace una vez.
        </p>
      )}

      {/* Credenciales */}
      <div>
        <button onClick={() => setShowInstructions(s => !s)} className="flex items-center gap-1.5 text-sm font-medium text-gray-700 mb-2">
          <ChevronDown size={14} className={`transition-transform ${showInstructions ? 'rotate-180' : ''}`}/>
          Credenciales de Google {status.credentials_configured && <span className="text-xs text-emerald-600">(configuradas)</span>}
        </button>
        {(showInstructions || (!status.connected && !status.credentials_configured)) && (
          <div className="space-y-3">
            <CredentialsInstructions redirectUri={status.redirect_uri}/>
            <input className="input w-full text-sm" placeholder="Client ID (…apps.googleusercontent.com)" value={clientId} onChange={e => setClientId(e.target.value)}/>
            <input className="input w-full text-sm" placeholder="Client Secret" type="password" value={clientSecret} onChange={e => setClientSecret(e.target.value)}/>
            {saveCreds.isError && <p className="text-xs text-red-500">Error al guardar las credenciales.</p>}
            <button onClick={() => clientId && clientSecret && saveCreds.mutate()} disabled={!clientId || !clientSecret || saveCreds.isPending} className="btn-primary text-sm disabled:opacity-40">
              {saveCreds.isPending ? <Loader2 size={13} className="animate-spin"/> : <Save size={13}/>} Guardar credenciales
            </button>
          </div>
        )}
      </div>

      {/* Disponibilidad */}
      {availability && (
        <div>
          <label className="label">Disponibilidad para citas</label>
          <p className="text-xs text-gray-400 mb-2">Horario en que el agente puede ofrecer citas. Solo se ofrecen huecos libres en tu calendario.</p>
          <div className="flex items-center gap-3 mb-3">
            <div>
              <span className="text-xs text-gray-500">Duración de la cita</span>
              <select className="input text-sm w-28 mt-0.5" value={availability.slot_minutes} onChange={e => setAvailability({ ...availability, slot_minutes: Number(e.target.value) })}>
                {[15, 30, 45, 60, 90].map(m => <option key={m} value={m}>{m} min</option>)}
              </select>
            </div>
            <div>
              <span className="text-xs text-gray-500">Zona horaria</span>
              <input className="input text-sm w-48 mt-0.5" value={availability.timezone} onChange={e => setAvailability({ ...availability, timezone: e.target.value })}/>
            </div>
          </div>
          <div className="space-y-1.5">
            {DAYS.map(d => {
              const range = availability.hours[d.key];
              return (
                <div key={d.key} className="flex items-center gap-3">
                  <label className="flex items-center gap-2 w-28 shrink-0 cursor-pointer">
                    <input type="checkbox" checked={!!range} onChange={() => toggleDay(d.key)} className="w-4 h-4 accent-[var(--primary)]"/>
                    <span className="text-sm text-gray-700">{d.label}</span>
                  </label>
                  {range ? (
                    <div className="flex items-center gap-1.5">
                      <input type="time" value={range[0]} onChange={e => setHours(d.key, 0, e.target.value)} className="input text-sm w-28 py-1"/>
                      <span className="text-gray-400 text-xs">a</span>
                      <input type="time" value={range[1]} onChange={e => setHours(d.key, 1, e.target.value)} className="input text-sm w-28 py-1"/>
                    </div>
                  ) : <span className="text-xs text-gray-400">Cerrado</span>}
                </div>
              );
            })}
          </div>
          <div className="flex justify-end mt-3">
            <button onClick={() => saveAvail.mutate()} disabled={saveAvail.isPending} className="btn-primary text-sm disabled:opacity-40">
              {saveAvail.isPending ? <Loader2 size={13} className="animate-spin"/> : <Save size={13}/>} Guardar disponibilidad
            </button>
          </div>
        </div>
      )}

      <p className="text-xs text-gray-400 flex items-center gap-1">
        <ExternalLink size={11}/> Para que el agente reserve citas, elige el objetivo "Reservar citas" en la pestaña Agente IA WhatsApp.
      </p>
    </div>
  );
}
