import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import MeetTranscriptsCard from './MeetTranscriptsCard';
import { Loader2, Save, CalendarClock, Check, Copy, ExternalLink, Link2, Unlink, ChevronDown, MapPin, Video, Users, BellRing } from 'lucide-react';

interface GcalStatus { credentials_configured: boolean; connected: boolean; email: string | null; redirect_uri: string; }
type Mode = 'online' | 'in_person' | 'both';
interface Availability { timezone: string; slot_minutes: number; hours: Record<string, [string, string] | undefined>; mode?: Mode; address?: string; remind_day_before?: boolean; remind_hours?: number; }
interface Templates { ok: boolean; templates?: Record<string, string>; error?: string; }

const MODES: { key: Mode; label: string; desc: string }[] = [
  { key: 'in_person', label: 'Presenciales', desc: 'La persona viene a tu local o consulta.' },
  { key: 'online', label: 'En línea', desc: 'Videollamada de Google Meet; el enlace se crea solo.' },
  { key: 'both', label: 'Ambas', desc: 'El agente pregunta a la persona cuál prefiere.' },
];
const TEMPLATE_LABEL: Record<string, string> = { recordatorio_cita_hoy: 'Recordatorio del mismo día', recordatorio_cita_vispera: 'Recordatorio del día antes' };
const TEMPLATE_STATUS: Record<string, string> = { APPROVED: 'Aprobada', PENDING: 'Pendiente de WhatsApp', REJECTED: 'Rechazada por WhatsApp', MISSING: 'Sin crear' };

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
  const [saveError, setSaveError] = useState('');
  const [savedOk, setSavedOk] = useState(false);
  const saveAvail = useMutation({
    mutationFn: () => api.put('/google-calendar/availability', availability).then(r => r.data),
    onMutate: () => { setSaveError(''); setSavedOk(false); },
    onSuccess: (d) => { setAvailability(d); setSavedOk(true); qc.invalidateQueries({ queryKey: ['gcal-availability'] }); },
    onError: (e: any) => { const m = e?.response?.data?.message; setSaveError(Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido guardar.')); },
  });
  const { data: tpl } = useQuery<Templates>({
    queryKey: ['gcal-reminder-templates'],
    queryFn: () => api.get('/google-calendar/reminder-templates').then(r => r.data),
    enabled: !!status?.connected,
  });
  const createTpl = useMutation({
    mutationFn: () => api.post('/google-calendar/reminder-templates').then(r => r.data as Templates),
    onSuccess: (d) => qc.setQueryData(['gcal-reminder-templates'], d),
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
          <p className="text-sm text-gray-500 mt-0.5">El agente reserva las citas en tu Google Calendar y manda la confirmación y los recordatorios por WhatsApp y, si la persona deja su correo, también por correo.</p>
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
        </div>
      )}

      {/* Tipo de cita */}
      {availability && (() => {
        const mode: Mode = availability.mode ?? 'online';
        const icon = { in_person: MapPin, online: Video, both: Users };
        return (
          <div className="border-t border-gray-100 pt-5">
            <label className="label">Tipo de cita</label>
            <p className="text-xs text-gray-400 mb-2">Cómo atiendes a quien reserva. Los mensajes de confirmación y los recordatorios llevan la dirección o el enlace según el caso.</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {MODES.map(m => {
                const Icon = icon[m.key]; const on = mode === m.key;
                return (
                  <button key={m.key} type="button" onClick={() => setAvailability({ ...availability, mode: m.key })}
                    className={`text-left rounded-xl border p-3 transition ${on ? 'border-[var(--primary)] bg-[var(--primary-light)]' : 'border-gray-100 bg-white hover:border-gray-200'}`}>
                    <span className="flex items-center gap-2 text-sm font-medium text-gray-900"><Icon size={14} className={on ? 'text-[var(--primary-dark)]' : 'text-gray-400'}/>{m.label}</span>
                    <span className="block text-xs text-gray-500 mt-1">{m.desc}</span>
                  </button>
                );
              })}
            </div>
            {mode !== 'online' && (
              <div className="mt-3">
                <span className="text-xs text-gray-500">Dirección de las citas presenciales</span>
                <input className="input text-sm w-full mt-0.5" maxLength={200} placeholder="Calle Mayor 12, 2.º B, Madrid" value={availability.address ?? ''} onChange={e => setAvailability({ ...availability, address: e.target.value })}/>
              </div>
            )}
          </div>
        );
      })()}

      {/* Recordatorios */}
      {availability && (
        <div className="border-t border-gray-100 pt-5">
          <label className="label">Recordatorios por WhatsApp</label>
          <p className="text-xs text-gray-400 mb-3">Cada recordatorio lleva dos botones: «Sí, asisto» y «Cambiar cita». Si la persona pulsa «Cambiar cita», la hora queda libre en tu calendario y el agente le ofrece otros huecos.</p>
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-sm text-gray-700 flex-wrap">
              <span>El mismo día,</span>
              <select className="input text-sm py-1" style={{ width: 76 }} value={availability.remind_hours ?? 2} onChange={e => setAvailability({ ...availability, remind_hours: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5, 6, 8, 12].map(h => <option key={h} value={h}>{h}</option>)}
              </select>
              <span>{(availability.remind_hours ?? 2) === 1 ? 'hora' : 'horas'} antes de la cita. Sale siempre.</span>
            </div>
            <label className="flex items-start gap-2 cursor-pointer">
              <input type="checkbox" checked={availability.remind_day_before !== false} onChange={e => setAvailability({ ...availability, remind_day_before: e.target.checked })} className="w-4 h-4 mt-0.5 accent-[var(--primary)]"/>
              <span className="text-sm text-gray-700">También el día antes<span className="block text-xs text-gray-400">No sale si la cita se reserva con menos de 24 horas: en ese caso solo llega el del mismo día.</span></span>
            </label>
          </div>

          {status.connected && (
            <div className="mt-4 rounded-xl border border-gray-100 bg-gray-50 p-3">
              <p className="text-xs text-gray-500 mb-2">WhatsApp solo deja escribir a quien lleva más de 24 horas sin contestar con un mensaje aprobado. Estos dos se crean solos al conectar el calendario:</p>
              {tpl?.ok && tpl.templates ? (
                <ul className="space-y-1">
                  {Object.entries(tpl.templates).map(([name, st]) => (
                    <li key={name} className="flex items-center justify-between text-xs">
                      <span className="text-gray-700">{TEMPLATE_LABEL[name] ?? name}</span>
                      <span className={st === 'APPROVED' ? 'text-emerald-700 font-medium' : st === 'REJECTED' ? 'text-red-600 font-medium' : 'text-amber-700 font-medium'}>{TEMPLATE_STATUS[st] ?? st}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-xs text-amber-700">{tpl?.error ? 'No se ha podido consultar WhatsApp. Revisa la conexión en Integraciones.' : 'Consultando…'}</p>}
              {tpl?.ok && Object.values(tpl.templates ?? {}).includes('MISSING') && (
                <button onClick={() => createTpl.mutate()} disabled={createTpl.isPending} className="btn-ghost text-xs mt-2 disabled:opacity-40">
                  {createTpl.isPending ? <Loader2 size={12} className="animate-spin"/> : <BellRing size={12}/>} Crear los mensajes que faltan
                </button>
              )}
              {createTpl.data && !createTpl.data.ok && <p className="text-xs text-red-600 mt-2">WhatsApp no ha aceptado la creación. Revisa la conexión en Integraciones.</p>}
              <p className="text-xs text-gray-400 mt-2">Mientras WhatsApp no los apruebe, el recordatorio solo llega a quien haya escrito en las últimas 24 horas.</p>
            </div>
          )}

          <p className="text-xs text-gray-500 mt-4">Quien reserva recibe también por correo la confirmación y estos mismos recordatorios, con el enlace o la dirección, si ha dejado su correo. A ti te avisamos por correo de cada cita nueva y de cada cambio. El correo saliente se configura en Integraciones.</p>

          <div className="flex items-center justify-end gap-3 mt-4">
            {saveError && <span className="text-sm text-red-600">{saveError}</span>}
            {savedOk && <span className="text-sm text-emerald-700 flex items-center gap-1"><Check size={14}/> Guardado</span>}
            <button onClick={() => saveAvail.mutate()} disabled={saveAvail.isPending} className="btn-primary text-sm disabled:opacity-40">
              {saveAvail.isPending ? <Loader2 size={13} className="animate-spin"/> : <Save size={13}/>} Guardar agenda y recordatorios
            </button>
          </div>
        </div>
      )}

      {status.connected && <MeetTranscriptsCard/>}

      <p className="text-xs text-gray-400 flex items-center gap-1">
        <ExternalLink size={11}/> Para que el agente reserve citas, elige el objetivo "Reservar citas" en la pestaña Agente IA WhatsApp.
      </p>
    </div>
  );
}
