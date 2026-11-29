import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Loader2 } from 'lucide-react';

interface Status {
  configured: boolean; host: string; port: number; user: string; uses_smtp_account: boolean;
  table_ready: boolean; enabled: boolean; saved: number; last_sync: { at: string; ok: boolean; saved: number; error?: string } | null;
}

/** Correo entrante: el buzón del que se leen los correos de los clientes para guardarlos en su ficha. */
export default function EmailInboxCard() {
  const qc = useQueryClient();
  const { data: st } = useQuery<Status>({ queryKey: ['email-inbox-status'], queryFn: () => api.get('/email-inbox/status').then(r => r.data) });
  const [f, setF] = useState({ host: '', port: '993', user: '', pass: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (st) setF(v => ({ ...v, host: st.host ?? '', port: String(st.port ?? 993), user: st.user ?? '' })); }, [st?.host, st?.port, st?.user]);

  const refresh = () => qc.invalidateQueries({ queryKey: ['email-inbox-status'] });
  const save = useMutation({
    mutationFn: (extra?: Record<string, unknown>) => api.put('/email-inbox/config', { ...f, ...(extra ?? {}) }),
    onSuccess: () => { setMsg({ ok: true, text: 'Guardado.' }); setF(v => ({ ...v, pass: '' })); refresh(); },
    onError: () => setMsg({ ok: false, text: 'No se ha podido guardar.' }),
  });
  const test = useMutation({
    mutationFn: () => api.post('/email-inbox/test', f).then(r => r.data),
    onSuccess: (r: any) => setMsg({ ok: !!r.ok, text: r.ok ? r.message : `No conecta: ${r.error}` }),
  });
  const sync = useMutation({
    mutationFn: () => api.post('/email-inbox/sync', {}).then(r => r.data),
    onSuccess: (r: any) => { setMsg({ ok: !!r.ok, text: r.ok ? `Revisados ${r.checked} correos; ${r.saved} nuevos guardados.` : r.error }); refresh(); },
  });
  if (!st) return null;
  const busy = save.isPending || test.isPending || sync.isPending;

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between gap-3 mb-1">
        <h3 className="font-semibold text-gray-900 text-sm">📥 Correo entrante (IMAP)</h3>
        <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${st.configured && st.enabled ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
          {!st.configured ? 'Sin configurar' : st.enabled ? 'Activo' : 'En pausa'}
        </span>
      </div>
      <p className="text-xs text-gray-500 mb-3">
        Lee del buzón los correos de tus clientes y los guarda en su ficha. Solo se leen los correos cuya dirección coincide con la de un cliente;
        no marca nada como leído ni borra nada. Es la parte de entrada del mismo buzón que usas para enviar: mismo usuario y contraseña, servidor «imap.» en vez de «smtp.».
      </p>
      {st.uses_smtp_account && st.configured && (
        <p className="text-xs text-sky-800 bg-sky-50 border border-sky-100 rounded-lg px-3 py-2 mb-3">
          Ahora usa la misma cuenta que el correo saliente ({st.user}). Rellena los campos solo si quieres leer otro buzón.
        </p>
      )}
      {!st.table_ready && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2 mb-3">
          Falta crear la tabla de correos en la base de datos (migración 031). Hasta entonces no se guarda ninguno.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <div><label className="label" htmlFor="im-host">Servidor</label><input id="im-host" className="input" value={f.host} onChange={e => setF({ ...f, host: e.target.value })} placeholder="imap.hostinger.com"/></div>
        <div><label className="label" htmlFor="im-port">Puerto</label><input id="im-port" type="number" className="input" value={f.port} onChange={e => setF({ ...f, port: e.target.value })} placeholder="993"/></div>
        <div><label className="label" htmlFor="im-user">Usuario</label><input id="im-user" className="input" value={f.user} onChange={e => setF({ ...f, user: e.target.value })} placeholder="tu@dominio.com"/></div>
        <div><label className="label" htmlFor="im-pass">Contraseña</label><input id="im-pass" type="password" className="input" value={f.pass} onChange={e => setF({ ...f, pass: e.target.value })} placeholder="Déjala vacía para no cambiarla"/></div>
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-3">
        <button type="button" className="btn-primary text-sm" disabled={busy} onClick={() => save.mutate(undefined)}>{save.isPending ? <Loader2 size={14} className="animate-spin"/> : null} Guardar</button>
        <button type="button" className="btn-ghost text-sm" disabled={busy} onClick={() => test.mutate()}>{test.isPending ? 'Probando…' : 'Probar conexión'}</button>
        <button type="button" className="btn-ghost text-sm" disabled={busy || !st.table_ready} onClick={() => sync.mutate()}>{sync.isPending ? 'Buscando…' : 'Buscar correos ahora'}</button>
        <button type="button" className="btn-ghost text-sm" disabled={busy} onClick={() => save.mutate({ enabled: !st.enabled })}>{st.enabled ? 'Pausar' : 'Reanudar'}</button>
      </div>
      {msg && <p className={`text-xs mt-2 ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`} role="status">{msg.text}</p>}
      <p className="text-xs text-gray-400 mt-2">
        {st.saved} {st.saved === 1 ? 'correo guardado' : 'correos guardados'}. Se revisa solo cada 10 minutos
        {st.last_sync ? ` · última revisión ${new Date(st.last_sync.at).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })}${st.last_sync.ok ? '' : ` (falló: ${st.last_sync.error})`}` : ''}.
      </p>
    </div>
  );
}
