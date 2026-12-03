import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import {
  KeyRound, Plus, ExternalLink, Trash2, PauseCircle, PlayCircle, RefreshCw, LogIn, Clock, AlertTriangle, CheckCircle2,
  Server, Copy, X, Power, DatabaseBackup, CalendarPlus, Mail, CreditCard, Loader2, ShieldCheck, Code2,
} from 'lucide-react';

interface Instance {
  id: string; slug: string; status: string; name: string | null; company: string | null; email: string | null; phone: string | null;
  url: string | null; provision_error: string | null; stopped: boolean; source: string; marketing: boolean;
  license_kind: 'trial' | 'subscription' | null; license_valid_until: string | null; trial_ends_at: string | null; delete_after: string | null;
  suspended_reason: string | null; client_id: string | null; stripe_subscription_id: string | null; days_left: number | null;
  created_at: string; ready_at: string | null; deleted_at: string | null; deletion_report: any; consent_at: string | null;
}
interface Overview {
  setup: { table: boolean; provisioner: boolean; license_key: boolean; domain: string; stripe: boolean; trial_days: number; grace_days: number; form_url: string; missing: string | null };
  instances: Instance[];
  capacity: { instances: number; max_instances: number; mem_available_mb: number; disk_free_mb: number; can_create: boolean } | null;
}

const STATUS: Record<string, { label: string; cls: string }> = {
  pending_verification: { label: 'Sin confirmar correo', cls: 'bg-gray-100 text-gray-600' },
  waiting:      { label: 'Lista de espera', cls: 'bg-amber-100 text-amber-800' },
  provisioning: { label: 'Creándose', cls: 'bg-sky-100 text-sky-800' },
  trial:        { label: 'En prueba', cls: 'bg-indigo-100 text-indigo-800' },
  active:       { label: 'Licencia activa', cls: 'bg-emerald-100 text-emerald-800' },
  suspended:    { label: 'Suspendida', cls: 'bg-orange-100 text-orange-800' },
  expired:      { label: 'Prueba terminada', cls: 'bg-red-100 text-red-800' },
  deleting:     { label: 'Borrándose', cls: 'bg-red-100 text-red-800' },
  deleted:      { label: 'Borrada', cls: 'bg-gray-100 text-gray-400' },
  failed:       { label: 'Creación fallida', cls: 'bg-red-100 text-red-800' },
};
const EVENTS: Record<string, string> = {
  solicitud: 'Solicitud desde el formulario', alta_manual: 'Alta desde el panel', correo_confirmado: 'Correo confirmado', lista_de_espera: 'A la lista de espera',
  creacion_iniciada: 'Creación iniciada', creacion_fallida: 'La creación ha fallado', reintento: 'Reintento de la creación', lista: 'Instalación lista',
  correo: 'Correo enviado', correo_fallido: 'Correo NO enviado', prueba_terminada: 'Prueba terminada', prueba_ampliada: 'Prueba ampliada',
  licencia_activada: 'Licencia activada', suspendida: 'Suspendida', reanudada: 'Reanudada', parada: 'Instalación parada', arrancada: 'Instalación arrancada',
  copia: 'Copia de seguridad', acceso_del_proveedor: 'Entraste en su plataforma', acceso_reenviado: 'Acceso reenviado', pago_iniciado: 'Abrió la página de pago',
  contratada: 'Contratada', factura_creada: 'Factura creada', factura_fallida: 'La factura no se pudo crear', cobro_fallido: 'Cobro fallido',
  suscripcion_cancelada: 'Suscripción cancelada', suscripcion_terminada: 'Suscripción terminada', borrado_fallido: 'El borrado ha fallado', borrado_incompleto: 'Borrado incompleto', borrada: 'Instalación borrada',
};

const fmt = (iso: string | null, time = false) => iso ? new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}) }) : '—';
const errorText = (e: any) => { const m = e?.response?.data?.message; return Array.isArray(m) ? m.join(' ') : (m || 'No se ha podido completar la operación.'); };

function Badge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, cls: 'bg-gray-100 text-gray-600' };
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${s.cls}`}>{s.label}</span>;
}

/** Días que quedan: es lo primero que hay que ver de cada instalación. */
function Remaining({ i }: { i: Instance }) {
  if (i.status === 'trial' && i.days_left !== null) {
    const urgent = i.days_left <= 3;
    return <span className={`inline-flex items-center gap-1 text-sm font-semibold ${urgent ? 'text-red-600' : 'text-gray-700'}`}><Clock size={14}/>{i.days_left === 0 ? 'Termina hoy' : `${i.days_left} día${i.days_left === 1 ? '' : 's'}`}</span>;
  }
  if (i.status === 'expired') return <span className="text-sm text-red-600 font-semibold">Se borra el {fmt(i.delete_after ?? i.trial_ends_at)}</span>;
  if (i.status === 'active') return <span className="text-sm text-gray-600">Hasta el {fmt(i.license_valid_until)}</span>;
  if (i.status === 'suspended') return <span className="text-sm text-orange-700">{i.suspended_reason === 'payment' ? 'Por impago' : 'A mano'}</span>;
  if (i.status === 'deleted') return <span className="text-sm text-gray-400">{fmt(i.deleted_at)}</span>;
  return <span className="text-sm text-gray-400">—</span>;
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`bg-white rounded-2xl shadow-xl w-full ${wide ? 'max-w-3xl' : 'max-w-md'} max-h-[90vh] overflow-y-auto`}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-900">{title}</h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar"><X size={18}/></button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

function Setup({ s }: { s: Overview['setup'] }) {
  const items: [boolean, string, string][] = [
    [s.table, 'Tabla de instalaciones', 'Pega en Supabase la migración 034_saas.sql.'],
    [s.license_key, 'Clave de licencias', 'Genera el par con scripts/generate-license-keys.js y pon LICENSE_PRIVATE_KEY en el .env.'],
    [s.provisioner && !!s.domain, 'Servidor de instalaciones', 'Instala el servidor nuevo y pon SAAS_PROV_URL, SAAS_PROV_SECRET y SAAS_INSTANCE_DOMAIN.'],
    [s.stripe, 'Cobro con Stripe', 'Opcional: SAAS_STRIPE_PRICE_ID y SAAS_STRIPE_WEBHOOK_SECRET. Sin ello, las licencias se activan a mano.'],
  ];
  if (items.every(i => i[0])) return null;
  return (
    <section className="card p-5 mb-5">
      <h2 className="font-semibold text-gray-900 mb-3 flex items-center gap-2"><ShieldCheck size={16} className="text-amber-500"/>Puesta en marcha</h2>
      <ul className="space-y-2">
        {items.map(([ok, label, help]) => (
          <li key={label} className="flex items-start gap-2 text-sm">
            {ok ? <CheckCircle2 size={16} className="text-emerald-500 mt-0.5 shrink-0"/> : <AlertTriangle size={16} className="text-amber-500 mt-0.5 shrink-0"/>}
            <span><span className="font-medium text-gray-900">{label}</span>{!ok && <span className="text-gray-500"> — {help}</span>}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function FormSnippet({ url, onClose }: { url: string; onClose: () => void }) {
  const code = `<div id="factuign-prueba"></div>\n<script src="${url}" async></script>`;
  const [copied, setCopied] = useState(false);
  return (
    <Modal title="Formulario para tu web" onClose={onClose}>
      <p className="text-sm text-gray-600 mb-3">Pega este código donde quieras que aparezca el formulario de la prueba gratuita. Quien lo rellene recibe un correo para confirmar y, al confirmarlo, se crea su instalación.</p>
      <pre className="text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 overflow-x-auto whitespace-pre-wrap break-all">{code}</pre>
      <p className="text-xs text-gray-500 mt-2">Opcional en el <code>div</code>: <code>data-color="#rrggbb"</code>, <code>data-titulo="…"</code>, <code>data-boton="…"</code>.</p>
      <div className="flex justify-between items-center gap-3 mt-4">
        <a href={url.replace('formulario.js', 'demo')} target="_blank" rel="noreferrer" className="btn-ghost"><ExternalLink size={15}/> Ver cómo queda</a>
        <button type="button" className="btn-primary" onClick={() => { navigator.clipboard.writeText(code); setCopied(true); }}><Copy size={15}/> {copied ? 'Copiado' : 'Copiar código'}</button>
      </div>
    </Modal>
  );
}

function NewInstance({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: '', company: '', email: '', phone: '' });
  const create = useMutation({ mutationFn: () => api.post('/saas', f), onSuccess: () => { qc.invalidateQueries({ queryKey: ['saas'] }); onClose(); } });
  const field = (k: keyof typeof f, label: string, type = 'text') => (
    <div><label className="label" htmlFor={`new-${k}`}>{label}</label><input id={`new-${k}`} type={type} className="input" value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })}/></div>
  );
  return (
    <Modal title="Nueva instalación" onClose={onClose}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); create.mutate(); }}>
        <p className="text-sm text-gray-600">Se crea al momento, sin pasar por el formulario ni confirmar el correo. El titular recibe el correo de bienvenida con su acceso y empieza la prueba.</p>
        {field('name', 'Nombre del titular')}{field('company', 'Empresa')}{field('email', 'Correo', 'email')}{field('phone', 'Teléfono (opcional)', 'tel')}
        {create.isError && <p className="text-red-600 text-sm" role="alert">{errorText(create.error)}</p>}
        <div className="flex justify-end gap-3 pt-1">
          <button type="button" onClick={onClose} className="btn-ghost">Cancelar</button>
          <button type="submit" disabled={create.isPending} className="btn-primary">{create.isPending ? 'Creando…' : 'Crear instalación'}</button>
        </div>
      </form>
    </Modal>
  );
}

function Detail({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery<{ instance: Instance; events: any[]; payments: any[]; server: any }>({ queryKey: ['saas', id], queryFn: () => api.get(`/saas/${id}`).then(r => r.data), refetchInterval: 15000 });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [panel, setPanel] = useState<'' | 'activate' | 'extend' | 'delete'>('');
  const [months, setMonths] = useState('1'); const [until, setUntil] = useState(''); const [days, setDays] = useState('7');
  const [confirm, setConfirm] = useState(''); const [notify, setNotify] = useState(true);

  const run = useMutation({
    mutationFn: (a: { path: string; body?: any; method?: 'post' | 'delete'; done?: string; open?: boolean }) =>
      (a.method === 'delete' ? api.delete(`/saas/${id}`, { data: a.body }) : api.post(`/saas/${id}/${a.path}`, a.body ?? {})).then(r => ({ r: r.data, a })),
    onSuccess: ({ r, a }) => {
      qc.invalidateQueries({ queryKey: ['saas'] }); setPanel(''); setConfirm('');
      if (a.open && r?.url) window.open(r.url, '_blank', 'noopener');
      setMsg({ ok: true, text: a.done ?? 'Hecho.' });
      if (a.method === 'delete') onClose();
    },
    onError: (e) => setMsg({ ok: false, text: errorText(e) }),
  });
  const act = (path: string, done: string, extra: Partial<Parameters<typeof run.mutate>[0]> = {}) => { setMsg(null); run.mutate({ path, done, ...extra }); };

  if (isLoading || !data) return <Modal title="Instalación" onClose={onClose} wide><p className="text-sm text-gray-400 flex items-center gap-2"><Loader2 size={15} className="animate-spin"/>Cargando…</p></Modal>;
  const i = data.instance;
  const alive = !['deleted', 'deleting', 'pending_verification', 'waiting'].includes(i.status);
  const usable = ['trial', 'active'].includes(i.status);
  const Btn = ({ icon: Icon, children, onClick, tone }: { icon: any; children: React.ReactNode; onClick: () => void; tone?: 'danger' }) => (
    <button type="button" disabled={run.isPending} onClick={onClick} className={`inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-xl border disabled:opacity-50 ${tone === 'danger' ? 'border-red-200 text-red-700 hover:bg-red-50' : 'border-gray-200 text-gray-700 hover:bg-gray-50'}`}><Icon size={15}/>{children}</button>
  );

  return (
    <Modal title={i.company || i.slug} onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Badge status={i.status}/><Remaining i={i}/>
        {i.stopped && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-gray-200 text-gray-700">Parada</span>}
        {i.url && <a href={i.url} target="_blank" rel="noreferrer" className="text-sm text-gray-500 hover:underline inline-flex items-center gap-1 ml-auto">{i.url.replace('https://', '')}<ExternalLink size={13}/></a>}
      </div>

      {i.provision_error && <p className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mb-4" role="alert">{i.provision_error}</p>}
      {msg && <p className={`text-sm rounded-xl px-3 py-2 mb-4 border ${msg.ok ? 'text-emerald-800 bg-emerald-50 border-emerald-100' : 'text-red-700 bg-red-50 border-red-100'}`} role="status">{msg.text}</p>}

      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm mb-5">
        <div><dt className="text-gray-400 text-xs">Titular</dt><dd className="text-gray-900">{i.name ?? '—'}</dd></div>
        <div><dt className="text-gray-400 text-xs">Correo</dt><dd className="text-gray-900 break-all">{i.email ?? '—'}</dd></div>
        <div><dt className="text-gray-400 text-xs">Teléfono</dt><dd className="text-gray-900">{i.phone ?? '—'}</dd></div>
        <div><dt className="text-gray-400 text-xs">Alta</dt><dd className="text-gray-900">{fmt(i.created_at, true)} · {i.source === 'panel' ? 'desde el panel' : 'formulario'}</dd></div>
        <div><dt className="text-gray-400 text-xs">Licencia</dt><dd className="text-gray-900">{i.license_kind === 'trial' ? 'Prueba' : i.license_kind === 'subscription' ? 'Suscripción' : '—'}{i.license_valid_until ? ` hasta el ${fmt(i.license_valid_until, true)}` : ''}</dd></div>
        <div><dt className="text-gray-400 text-xs">Borrado previsto</dt><dd className={i.delete_after && i.license_kind === 'trial' ? 'text-red-600 font-medium' : 'text-gray-900'}>{i.delete_after && i.license_kind === 'trial' ? fmt(i.delete_after, true) : 'No'}</dd></div>
        {data.server && <div className="col-span-2"><dt className="text-gray-400 text-xs">Servidor</dt><dd className="text-gray-900 inline-flex items-center gap-1.5"><Server size={14} className="text-gray-400"/>{data.server.containers_running ?? 0} de {data.server.containers_total ?? 0} servicios en marcha · {data.server.disk_mb ?? 0} MB en disco{data.server.step && data.server.status !== 'ready' ? ` · paso «${data.server.step}»` : ''}</dd></div>}
        {i.client_id && <div className="col-span-2"><dt className="text-gray-400 text-xs">Cliente en factuIGN</dt><dd><Link to={`/clients/${i.client_id}`} className="text-[color:var(--primary)] hover:underline">Abrir su ficha y sus facturas</Link></dd></div>}
      </dl>

      {i.status !== 'deleted' && (
        <div className="flex flex-wrap gap-2 mb-2">
          {usable && <Btn icon={LogIn} onClick={() => act('enter', 'Se ha abierto su plataforma en otra pestaña. El acceso queda anotado en el historial.', { open: true })}>Entrar en su plataforma</Btn>}
          {alive && i.status !== 'provisioning' && <Btn icon={KeyRound} onClick={() => setPanel(panel === 'activate' ? '' : 'activate')}>Activar licencia</Btn>}
          {['trial', 'expired'].includes(i.status) && i.license_kind === 'trial' && <Btn icon={CalendarPlus} onClick={() => setPanel(panel === 'extend' ? '' : 'extend')}>Ampliar prueba</Btn>}
          {['trial', 'active', 'expired'].includes(i.status) && <Btn icon={PauseCircle} onClick={() => act('suspend', 'Licencia desactivada: el cliente ve su instalación bloqueada. Sus datos se conservan.')}>Desactivar licencia</Btn>}
          {i.status === 'suspended' && <Btn icon={PlayCircle} onClick={() => act('resume', 'Licencia reactivada.')}>Reactivar licencia</Btn>}
          {['failed', 'waiting', 'pending_verification'].includes(i.status) && <Btn icon={RefreshCw} onClick={() => act('retry', 'Creación en marcha.')}>{i.status === 'failed' ? 'Reintentar' : 'Crear ahora'}</Btn>}
          {usable && <Btn icon={Mail} onClick={() => act('resend-access', 'Correo de acceso enviado al titular.')}>Reenviar acceso</Btn>}
          {alive && i.status !== 'provisioning' && <Btn icon={CreditCard} onClick={() => { setMsg(null); run.mutate({ path: 'pay-link', done: 'Enlace de pago copiado: envíaselo al cliente.' }, { onSuccess: ({ r }) => navigator.clipboard?.writeText(r.url) }); }}>Copiar enlace de pago</Btn>}
          {alive && i.url && i.status !== 'provisioning' && <Btn icon={DatabaseBackup} onClick={() => act('backup', 'Copia de seguridad hecha en el servidor de instalaciones.')}>Copia de seguridad</Btn>}
          {alive && i.url && i.status !== 'provisioning' && <Btn icon={Power} onClick={() => act(i.stopped ? 'start' : 'stop', i.stopped ? 'Instalación arrancada.' : 'Instalación parada. Los datos se conservan.')}>{i.stopped ? 'Arrancar' : 'Parar'}</Btn>}
          <Btn icon={Trash2} tone="danger" onClick={() => setPanel(panel === 'delete' ? '' : 'delete')}>Borrar todo</Btn>
        </div>
      )}

      {panel === 'activate' && (
        <form className="mt-3 p-4 rounded-xl border border-gray-200 bg-gray-50 flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); act('activate', 'Licencia activada. La instalación la recibe en unos segundos.', { body: until ? { until } : { months: Number(months) } }); }}>
          <div><label className="label" htmlFor="act-months">Meses</label><input id="act-months" type="number" min={1} max={36} className="input w-24" value={months} onChange={e => { setMonths(e.target.value); setUntil(''); }}/></div>
          <div><label className="label" htmlFor="act-until">o hasta el día</label><input id="act-until" type="date" className="input" value={until} onChange={e => setUntil(e.target.value)}/></div>
          <button type="submit" disabled={run.isPending} className="btn-primary">Activar</button>
          <p className="text-xs text-gray-500 basis-full">Úsalo cuando cobres por otra vía (transferencia, cortesía). Con Stripe la licencia se renueva sola con cada cuota. Al activarla desaparece la fecha de borrado.</p>
        </form>
      )}
      {panel === 'extend' && (
        <form className="mt-3 p-4 rounded-xl border border-gray-200 bg-gray-50 flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); act('extend', 'Prueba ampliada. Se ha avisado al titular por correo.', { body: { days: Number(days) } }); }}>
          <div><label className="label" htmlFor="ext-days">Días más</label><input id="ext-days" type="number" min={1} max={90} className="input w-24" value={days} onChange={e => setDays(e.target.value)}/></div>
          <button type="submit" disabled={run.isPending} className="btn-primary">Ampliar</button>
        </form>
      )}
      {panel === 'delete' && (
        <form className="mt-3 p-4 rounded-xl border border-red-200 bg-red-50" onSubmit={e => { e.preventDefault(); setMsg(null); run.mutate({ path: '', method: 'delete', body: { confirm, notify } }); }}>
          <p className="text-sm text-red-800 font-semibold mb-1">Esto borra todo lo del cliente y no se puede deshacer</p>
          <p className="text-sm text-red-800 mb-3">Se eliminan su base de datos, sus ficheros, sus usuarios y sus copias de seguridad. {i.stripe_subscription_id ? 'También se cancela su suscripción en Stripe. ' : ''}Aquí solo queda la constancia del borrado.</p>
          <label className="label" htmlFor="del-confirm">Escribe <span className="font-mono normal-case">{i.slug}</span> para confirmar</label>
          <input id="del-confirm" className="input mb-3" value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="off"/>
          <label className="flex items-center gap-2 text-sm text-red-900 mb-3"><input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)}/>Avisar al titular por correo de que sus datos se han borrado</label>
          <button type="submit" disabled={run.isPending || confirm !== i.slug} className="inline-flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-xl bg-red-600 text-white disabled:opacity-40"><Trash2 size={15}/>{run.isPending ? 'Borrando…' : 'Borrar definitivamente'}</button>
        </form>
      )}

      {i.status === 'deleted' && i.deletion_report && (
        <p className="text-sm text-gray-600 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 mb-4">Borrada el {fmt(i.deleted_at, true)}. Comprobación del servidor: {i.deletion_report.containers_left ?? 0} contenedores, {i.deletion_report.volumes_left ?? 0} volúmenes y {i.deletion_report.networks_left ?? 0} redes restantes.</p>
      )}

      {data.payments.length > 0 && (
        <section className="mt-6">
          <h3 className="text-sm font-semibold text-gray-900 mb-2">Cuotas cobradas</h3>
          <ul className="divide-y divide-gray-100 text-sm">
            {data.payments.map((p: any) => (
              <li key={p.id} className="py-2 flex items-center gap-3">
                <span className="text-gray-500 w-28 shrink-0">{fmt(p.created_at)}</span>
                <span className="font-medium text-gray-900">{Number(p.amount).toFixed(2)} {p.currency}</span>
                <span className="ml-auto text-gray-500">{p.invoice ? `Factura ${p.invoice.invoice_number}` : 'Sin factura'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-6">
        <h3 className="text-sm font-semibold text-gray-900 mb-2">Historial</h3>
        {data.events.length === 0 ? <p className="text-sm text-gray-400">Sin movimientos.</p> : (
          <ul className="space-y-1.5 text-sm max-h-64 overflow-y-auto pr-1">
            {data.events.map((e: any) => (
              <li key={e.id} className="flex gap-3">
                <span className="text-gray-400 w-36 shrink-0">{fmt(e.created_at, true)}</span>
                <span className="text-gray-800 min-w-0">{EVENTS[e.type] ?? e.type}{e.detail?.subject ? `: «${e.detail.subject}»` : ''}{e.detail?.error ? `: ${e.detail.error}` : ''}{e.detail?.days ? ` (${e.detail.days} días)` : ''}{e.actor && e.actor !== 'sistema' ? <span className="text-gray-400"> · {e.actor}</span> : null}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Modal>
  );
}

interface Price { configured: boolean; amount?: number; currency?: string; interval?: string; product?: string }

function PriceCard() {
  const qc = useQueryClient();
  const { data, error } = useQuery<Price>({ queryKey: ['saas-price'], queryFn: () => api.get('/saas/price').then(r => r.data), retry: false });
  const [value, setValue] = useState('');
  const [done, setDone] = useState(false);
  const save = useMutation({
    mutationFn: (amount: string) => api.put('/saas/price', { amount }).then(r => r.data as Price),
    onSuccess: p => { qc.setQueryData(['saas-price'], p); setValue(''); setDone(true); },
  });
  if (error || !data?.configured) return null;
  const now = `${(data.amount ?? 0).toLocaleString('es-ES', { minimumFractionDigits: 2 })} ${data.currency === 'EUR' ? '€' : data.currency}`;
  const n = Number(value.replace(',', '.'));
  const valid = value !== '' && Number.isFinite(n) && n >= 1 && n <= 10000 && n !== data.amount;
  return (
    <section className="card p-5 mb-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-semibold text-gray-900 flex items-center gap-2"><CreditCard size={16} style={{ color: 'var(--primary)' }}/>Precio de la suscripción</h2>
          <p className="text-2xl font-bold text-gray-900 mt-1">{now}<span className="text-base font-medium text-gray-400"> al mes</span></p>
          <p className="text-xs text-gray-500 mt-1">{data.product}</p>
        </div>
        <form className="flex items-end gap-2" onSubmit={e => { e.preventDefault(); if (valid && window.confirm(`¿Cambiar el precio a ${n.toLocaleString('es-ES', { minimumFractionDigits: 2 })} al mes? Se aplica a quien contrate a partir de ahora.`)) save.mutate(value); }}>
          <div>
            <label htmlFor="saas-price" className="block text-xs text-gray-500 mb-1">Precio nuevo al mes</label>
            <input id="saas-price" inputMode="decimal" className="input w-32" placeholder={String(data.amount ?? '')} value={value} onChange={e => { setValue(e.target.value); setDone(false); }}/>
          </div>
          <button type="submit" disabled={!valid || save.isPending} className="btn-primary">{save.isPending ? <Loader2 size={16} className="animate-spin"/> : null} Cambiar precio</button>
        </form>
      </div>
      <p className="text-xs text-gray-500 mt-3">El precio nuevo se cobra a quien contrate desde ahora. Quien ya está suscrito sigue pagando lo que contrató.</p>
      {done && <p className="text-sm text-emerald-700 mt-2" role="status">Precio cambiado.</p>}
      {save.error && <p className="text-sm text-red-700 mt-2" role="alert">{errorText(save.error)}</p>}
    </section>
  );
}

export default function SaasPage() {
  const { data, isLoading, error } = useQuery<Overview>({ queryKey: ['saas'], queryFn: () => api.get('/saas').then(r => r.data), refetchInterval: 30000, retry: false });
  const [open, setOpen] = useState<string | null>(null);
  const [modal, setModal] = useState<'' | 'new' | 'form'>('');
  const [filter, setFilter] = useState<'live' | 'all'>('live');

  if (error) return <div className="p-6"><div className="card p-5 text-sm text-red-700" role="alert">{errorText(error)}</div></div>;
  const all = data?.instances ?? [];
  const rows = filter === 'live' ? all.filter(i => i.status !== 'deleted') : all;
  const count = (s: string[]) => all.filter(i => s.includes(i.status)).length;
  const ready = !!data && data.setup.table && data.setup.license_key && data.setup.provisioner && !!data.setup.domain;
  const cap = data?.capacity;

  return (
    <div className="p-6">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Licencias</h1>
          <p className="text-sm text-gray-500 mt-0.5">Instalaciones de clientes: pruebas de {data?.setup.trial_days ?? 14} días y suscripciones</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setModal('form')} disabled={!ready} className="btn-outline"><Code2 size={16}/> Formulario para la web</button>
          <button type="button" onClick={() => setModal('new')} disabled={!ready} className="btn-primary"><Plus size={16}/> Nueva instalación</button>
        </div>
      </div>

      {data && <Setup s={data.setup}/>}
      {data?.setup.stripe && <PriceCard/>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <div className="card p-4"><p className="text-xs text-gray-500">En prueba</p><p className="text-2xl font-bold text-gray-900">{count(['trial'])}</p></div>
        <div className="card p-4"><p className="text-xs text-gray-500">Con licencia activa</p><p className="text-2xl font-bold text-gray-900">{count(['active'])}</p></div>
        <div className="card p-4"><p className="text-xs text-gray-500">Requieren atención</p><p className={`text-2xl font-bold ${count(['failed', 'waiting', 'suspended', 'expired', 'deleting']) ? 'text-red-600' : 'text-gray-900'}`}>{count(['failed', 'waiting', 'suspended', 'expired', 'deleting'])}</p></div>
        <div className="card p-4">
          <p className="text-xs text-gray-500">Servidor de instalaciones</p>
          {cap ? (<>
            <p className="text-2xl font-bold text-gray-900">{cap.instances}<span className="text-base font-medium text-gray-400"> de {cap.max_instances}</span></p>
            <div className="h-1.5 rounded-full bg-gray-100 mt-2 overflow-hidden" role="progressbar" aria-valuenow={cap.instances} aria-valuemin={0} aria-valuemax={cap.max_instances} aria-label="Plazas ocupadas"><div className="h-full rounded-full" style={{ width: `${Math.min(100, (cap.instances / Math.max(1, cap.max_instances)) * 100)}%`, background: cap.can_create ? 'var(--primary)' : '#dc2626' }}/></div>
            <p className="text-xs text-gray-400 mt-1">{(cap.mem_available_mb / 1024).toFixed(1)} GB de memoria y {(cap.disk_free_mb / 1024).toFixed(0)} GB de disco libres</p>
          </>) : <p className="text-sm text-gray-400 mt-1">{data?.setup.provisioner ? 'No responde' : 'Sin configurar'}</p>}
        </div>
      </div>

      <div className="flex gap-2 mb-3" role="group" aria-label="Filtro">
        {([['live', 'En curso'], ['all', 'Todas, también las borradas']] as const).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={`text-sm px-3 py-1.5 rounded-full border ${filter === k ? 'font-semibold text-white border-transparent' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`} style={filter === k ? { background: 'var(--primary)' } : undefined}>{label}</button>
        ))}
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-gray-500 border-b border-gray-100">
            <th className="px-4 py-3 font-semibold">Cliente</th><th className="px-4 py-3 font-semibold">Estado</th><th className="px-4 py-3 font-semibold">Tiempo</th><th className="px-4 py-3 font-semibold">Dirección</th><th className="px-4 py-3 font-semibold">Alta</th>
          </tr></thead>
          <tbody>
            {isLoading && <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-400">Cargando…</td></tr>}
            {!isLoading && rows.length === 0 && <tr><td colSpan={5} className="px-4 py-10 text-center text-gray-400">Todavía no hay instalaciones. Pega el formulario en tu web o crea una a mano.</td></tr>}
            {rows.map(i => (
              <tr key={i.id} className="border-b border-gray-50 last:border-0 hover:bg-gray-50 cursor-pointer" onClick={() => setOpen(i.id)}>
                <td className="px-4 py-3">
                  <button type="button" className="text-left" onClick={e => { e.stopPropagation(); setOpen(i.id); }}>
                    <span className="block font-medium text-gray-900">{i.company || (i.status === 'deleted' ? 'Instalación borrada' : i.slug)}</span>
                    <span className="block text-xs text-gray-500">{i.name}{i.email ? ` · ${i.email}` : ''}</span>
                  </button>
                </td>
                <td className="px-4 py-3"><Badge status={i.status}/></td>
                <td className="px-4 py-3"><Remaining i={i}/></td>
                <td className="px-4 py-3 text-gray-500">{i.url ? <a href={i.url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} className="hover:underline inline-flex items-center gap-1">{i.url.replace('https://', '')}<ExternalLink size={12}/></a> : '—'}</td>
                <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{fmt(i.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {open && <Detail id={open} onClose={() => setOpen(null)}/>}
      {modal === 'new' && <NewInstance onClose={() => setModal('')}/>}
      {modal === 'form' && data && <FormSnippet url={data.setup.form_url} onClose={() => setModal('')}/>}
    </div>
  );
}
