import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import {
  KeyRound, Plus, ExternalLink, Trash2, PauseCircle, PlayCircle, RefreshCw, LogIn, Clock, AlertTriangle, CheckCircle2,
  Server, Copy, X, Power, DatabaseBackup, CalendarPlus, Mail, CreditCard, Loader2, ShieldCheck, Code2, Users, Layers, AtSign, MailX,
} from 'lucide-react';

type ProductKey = 'oneway' | 'wayp';
type Capacity = { instances: number; max_instances: number; mem_available_mb: number; disk_free_mb: number; can_create: boolean };
interface ProductInfo {
  key: ProductKey; name: string; users: boolean; default_users: number | null; suggested: { month: string; year: string; setup: string };
  plans_table?: boolean; plans?: PlanInfo[];
  table: boolean; provisioner: boolean; license_key: boolean; domain: string; stripe: boolean; trial_days: number; ready: boolean;
  env: { url: string; secret: string; domain: string }; capacity: Capacity | null;
}
interface Instance {
  id: string; slug: string; status: string; name: string | null; company: string | null; email: string | null; phone: string | null;
  url: string | null; provision_error: string | null; stopped: boolean; source: string; marketing: boolean;
  license_kind: 'trial' | 'subscription' | null; license_valid_until: string | null; trial_ends_at: string | null; delete_after: string | null;
  suspended_reason: string | null; client_id: string | null; stripe_subscription_id: string | null; days_left: number | null;
  created_at: string; ready_at: string | null; deleted_at: string | null; deletion_report: any; consent_at: string | null;
  product: ProductKey; max_users?: number | null; plan?: string; plan_name?: string; mail_bounced?: { reason: string; at: string } | null;
}
interface Overview {
  setup: { table: boolean; provisioner: boolean; license_key: boolean; domain: string; stripe: boolean; trial_days: number; grace_days: number; form_url: string; missing: string | null };
  instances: Instance[];
  products?: ProductInfo[];
  capacity: Capacity | null;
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
  correo_rebotado: 'Correo devuelto: no llegó', correo_cambiado: 'Correo del titular cambiado',
  plan: 'Cambio de plan', suscripcion_ajustada: 'Cuota de Stripe ajustada', recuperacion_no_enviada: 'Recuperación de contraseña NO enviada',
  correo: 'Correo enviado', correo_fallido: 'Correo NO enviado', prueba_terminada: 'Prueba terminada', prueba_ampliada: 'Prueba ampliada',
  licencia_activada: 'Licencia activada', suspendida: 'Suspendida', reanudada: 'Reanudada', parada: 'Instalación parada', arrancada: 'Instalación arrancada',
  copia: 'Copia de seguridad', acceso_del_proveedor: 'Entraste en su plataforma', acceso_reenviado: 'Acceso reenviado', pago_iniciado: 'Abrió la página de pago',
  contratada: 'Contratada', factura_creada: 'Factura creada', factura_fallida: 'La factura no se pudo crear', cobro_fallido: 'Cobro fallido',
  suscripcion_cancelada: 'Suscripción cancelada', suscripcion_terminada: 'Suscripción terminada', usuarios: 'Tope de usuarios cambiado', borrado_fallido: 'El borrado ha fallado', borrado_incompleto: 'Borrado incompleto', borrada: 'Instalación borrada',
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

function Setup({ s, product }: { s: Overview['setup']; product?: ProductInfo }) {
  const wayp = product?.key === 'wayp';
  const items: [boolean, string, string][] = wayp ? [
    [s.table, 'Tabla de instalaciones', 'Pega en Supabase la migración 034_saas.sql.'],
    [product!.table, 'Columna de producto', 'Pega en Supabase la migración 036_saas_productos.sql.'],
    [product!.license_key, 'Clave de licencias', 'Sirve la misma de OneWay (LICENSE_PRIVATE_KEY) o una propia en SAAS_WAYP_LICENSE_PRIVATE_KEY. La clave pública es la que pide el instalador de Wayp.'],
    [product!.provisioner && !!product!.domain, 'Servidor de instalaciones de Wayp', `Instala el VPS de Wayp (deploy/instalar-base.sh) y pon ${product!.env.url}, ${product!.env.secret} y ${product!.env.domain} en el .env.`],
    [product!.stripe, 'Cobro con Stripe', 'Opcional: pulsa «Preparar Stripe» aquí debajo. Sin ello, las licencias de Wayp se activan a mano.'],
  ] : [
    [s.table, 'Tabla de instalaciones', 'Pega en Supabase la migración 034_saas.sql.'],
    [s.license_key, 'Clave de licencias', 'Genera el par con scripts/generate-license-keys.js y pon LICENSE_PRIVATE_KEY en el .env.'],
    [s.provisioner && !!s.domain, 'Servidor de instalaciones', 'Instala el servidor nuevo y pon SAAS_PROV_URL, SAAS_PROV_SECRET y SAAS_INSTANCE_DOMAIN.'],
    [s.stripe, 'Cobro con Stripe', 'Opcional: conecta Stripe en Configuración → Integraciones y pulsa «Preparar Stripe» aquí debajo. Sin ello, las licencias se activan a mano.'],
  ];
  if (items.every(i => i[0])) return null;
  return (
    <section className="card p-5 mb-5">
      <h2 className="font-semibold text-gray-900 mb-3 flex items-center gap-2"><ShieldCheck size={16} className="text-amber-500"/>Puesta en marcha{product ? ` de ${product.name}` : ''}</h2>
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

function NewInstance({ onClose, product }: { onClose: () => void; product?: ProductInfo }) {
  const qc = useQueryClient();
  const wayp = product?.key === 'wayp';
  const [f, setF] = useState({ name: '', company: '', email: '', phone: '' });
  const plans = (product?.plans ?? []).filter(p => p.available);
  const [plan, setPlan] = useState('base');
  const [users, setUsers] = useState(String(product?.default_users ?? 2));
  const pickPlan = (k: string) => { setPlan(k); const d = plans.find(p => p.key === k); if (d?.default_users) setUsers(String(d.default_users)); };
  const included = plans.find(p => p.key === plan)?.default_users ?? product?.default_users ?? 2;
  // Cliente ya dado de alta: la licencia queda unida a su ficha, su portal y sus facturas.
  const [q, setQ] = useState('');
  const [client, setClient] = useState<{ id: string; name: string; company?: string; email?: string; phone_whatsapp?: string } | null>(null);
  const found = useQuery<{ data: any[] }>({ queryKey: ['saas-clients', q], queryFn: () => api.get('/clients', { params: { search: q, limit: 6 } }).then(r => r.data), enabled: q.trim().length >= 2 && !client });
  const choose = (c: any) => { setClient(c); setQ(''); setF({ name: c.name ?? '', company: c.company ?? '', email: c.email ?? '', phone: c.phone_whatsapp ?? '' }); };
  const [start, setStart] = useState<'trial' | 'paid'>(wayp ? 'paid' : 'trial');
  const [months, setMonths] = useState('1');
  const create = useMutation({
    mutationFn: () => api.post('/saas', { ...f, product: product?.key ?? 'oneway', ...(client ? { client_id: client.id } : {}), ...(plans.length > 1 ? { plan } : {}), ...(product?.users ? { max_users: Number(users) } : {}), ...(start === 'paid' ? { months: Number(months) } : {}) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['saas'] }); onClose(); },
  });
  const field = (k: keyof typeof f, label: string, type = 'text') => (
    <div><label className="label" htmlFor={`new-${k}`}>{label}</label><input id={`new-${k}`} type={type} className="input" value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })}/></div>
  );
  return (
    <Modal title={`Nueva instalación${product ? ` de ${product.name}` : ''}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); create.mutate(); }}>
        <p className="text-sm text-gray-600">Se crea al momento, sin pasar por el formulario ni confirmar el correo. El titular recibe el correo de bienvenida con su acceso.</p>
        <div>
          <label className="label" htmlFor="new-client">Cliente de factuIGN (opcional)</label>
          {client ? (
            <p className="text-sm rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 flex items-center justify-between gap-3"><span><strong>{client.name}</strong>{client.company ? ` · ${client.company}` : ''}</span><button type="button" className="text-xs text-gray-500 hover:underline" onClick={() => setClient(null)}>Quitar</button></p>
          ) : (
            <>
              <input id="new-client" className="input" placeholder="Busca por nombre, empresa o correo" value={q} onChange={e => setQ(e.target.value)} autoComplete="off"/>
              {q.trim().length >= 2 && (
                <ul className="mt-1 rounded-xl border border-gray-200 divide-y divide-gray-100 max-h-44 overflow-auto">
                  {(found.data?.data ?? []).map(c => <li key={c.id}><button type="button" className="w-full text-left text-sm px-3 py-2 hover:bg-gray-50" onClick={() => choose(c)}><strong>{c.name}</strong>{c.company ? ` · ${c.company}` : ''}<span className="text-gray-400"> {c.email ?? 'sin correo'}</span></button></li>)}
                  {!found.isLoading && !(found.data?.data ?? []).length && <li className="text-sm text-gray-500 px-3 py-2">Ningún cliente con ese texto. Puedes escribir sus datos abajo.</li>}
                </ul>
              )}
            </>
          )}
          <p className="text-xs text-gray-500 mt-1">Si lo eliges, la licencia queda unida a su ficha: sus facturas, su portal y sus tickets. Si no, el cliente se crea solo con el primer pago.</p>
        </div>
        {plans.length > 1 && (
          <fieldset>
            <legend className="label">Plan</legend>
            {plans.map(pl => (
              <label key={pl.key} className="flex items-start gap-2 text-sm text-gray-700 mb-2"><input type="radio" name="new-plan" className="mt-1" checked={plan === pl.key} onChange={() => pickPlan(pl.key)}/><span><strong>{pl.name}</strong> · {pl.default_users} usuarios incluidos<br/><span className="text-gray-500">{pl.includes}</span></span></label>
            ))}
          </fieldset>
        )}
        {field('name', 'Nombre del titular')}{field('company', 'Empresa')}{field('email', 'Correo', 'email')}{field('phone', 'Teléfono (opcional)', 'tel')}
        {product?.users && (
          <div><label className="label" htmlFor="new-users">Usuarios incluidos en la licencia</label><input id="new-users" type="number" min={1} max={500} className="input w-28" value={users} onChange={e => setUsers(e.target.value)}/><p className="text-xs text-gray-500 mt-1">La instalación no deja crear más usuarios que estos. El plan incluye {included}{Number(users) > included ? `: los ${Number(users) - included} de más se cobran aparte en cada cuota, si el plan tiene precio de usuario adicional` : ''}. Se puede cambiar después.</p></div>
        )}
        <fieldset>
          <legend className="label">Cómo empieza</legend>
          <label className="flex items-start gap-2 text-sm text-gray-700 mb-2"><input type="radio" name="new-start" className="mt-1" checked={start === 'paid'} onChange={() => setStart('paid')}/><span>Ya pagada: licencia activa durante <input aria-label="Meses pagados" type="number" min={1} max={36} className="input mx-1" style={{ width: '4.5rem', display: 'inline-block', padding: '0.25rem 0.5rem' }} value={months} onChange={e => { setMonths(e.target.value); setStart('paid'); }}/> meses, sin fecha de borrado</span></label>
          <label className="flex items-start gap-2 text-sm text-gray-700"><input type="radio" name="new-start" className="mt-1" checked={start === 'trial'} onChange={() => setStart('trial')}/><span>En prueba de {product?.trial_days ?? 14} días: si no contrata, se bloquea y se borran sus datos</span></label>
        </fieldset>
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
  const [panel, setPanel] = useState<'' | 'activate' | 'extend' | 'delete' | 'users' | 'plan' | 'email'>('');
  const [newEmail, setNewEmail] = useState('');
  const [seats, setSeats] = useState('');
  const [months, setMonths] = useState('1'); const [until, setUntil] = useState(''); const [days, setDays] = useState('7');
  const [confirm, setConfirm] = useState(''); const [notify, setNotify] = useState(true);

  const run = useMutation({
    mutationFn: (a: { path: string; body?: any; method?: 'post' | 'delete'; done?: string; open?: boolean }) =>
      (a.method === 'delete' ? api.delete(`/saas/${id}`, { data: a.body }) : api.post(`/saas/${id}/${a.path}`, a.body ?? {})).then(r => ({ r: r.data, a })),
    onSuccess: ({ r, a }) => {
      qc.invalidateQueries({ queryKey: ['saas'] }); setPanel(''); setConfirm('');
      if (a.open && r?.url) window.open(r.url, '_blank', 'noopener');
      // Cambios de usuarios o de plan: se dice qué ha pasado con la cuota de Stripe.
      const bill = r?.billing === 'updated' ? ' Su cuota de Stripe ya está cambiada: la diferencia va en su próxima factura.'
        : r?.billing === 'none' ? ' Todavía no paga por Stripe: se le cobrará así cuando contrate.'
        : r?.billing === 'no_price' ? ' Este plan no tiene precio de usuario adicional: los usuarios de más no se están cobrando.' : '';
      setMsg({ ok: true, text: (a.done ?? 'Hecho.') + bill });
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
        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-gray-900 text-white">{i.plan_name ?? (i.product === 'wayp' ? 'Wayp' : 'OneWay')}</span>
        <Badge status={i.status}/><Remaining i={i}/>
        {i.stopped && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-gray-200 text-gray-700">Parada</span>}
        {i.url && <a href={i.url} target="_blank" rel="noreferrer" className="text-sm text-gray-500 hover:underline inline-flex items-center gap-1 ml-auto">{i.url.replace('https://', '')}<ExternalLink size={13}/></a>}
      </div>

      {i.provision_error && <p className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mb-4" role="alert">{i.provision_error}</p>}
      {i.mail_bounced && (
        <div className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2 mb-4 flex flex-wrap items-center gap-2" role="alert">
          <MailX size={16} className="shrink-0"/><span className="flex-1 min-w-[12rem]"><strong>Los correos a este titular no llegan.</strong> {i.mail_bounced.reason} Último aviso: {fmt(i.mail_bounced.at, true)}.</span>
          <button type="button" className="btn-outline text-sm" onClick={() => { setNewEmail(''); setPanel('email'); }}>Cambiar correo</button>
        </div>
      )}
      {msg && <p className={`text-sm rounded-xl px-3 py-2 mb-4 border ${msg.ok ? 'text-emerald-800 bg-emerald-50 border-emerald-100' : 'text-red-700 bg-red-50 border-red-100'}`} role="status">{msg.text}</p>}

      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm mb-5">
        <div><dt className="text-gray-400 text-xs">Titular</dt><dd className="text-gray-900">{i.name ?? '—'}</dd></div>
        <div><dt className="text-gray-400 text-xs">Correo</dt><dd className="text-gray-900 break-all">{i.email ?? '—'}</dd></div>
        <div><dt className="text-gray-400 text-xs">Teléfono</dt><dd className="text-gray-900">{i.phone ?? '—'}</dd></div>
        <div><dt className="text-gray-400 text-xs">Alta</dt><dd className="text-gray-900">{fmt(i.created_at, true)} · {i.source === 'panel' ? 'desde el panel' : 'formulario'}</dd></div>
        <div><dt className="text-gray-400 text-xs">Licencia</dt><dd className="text-gray-900">{i.license_kind === 'trial' ? 'Prueba' : i.license_kind === 'subscription' ? 'Suscripción' : '—'}{i.license_valid_until ? ` hasta el ${fmt(i.license_valid_until, true)}` : ''}</dd></div>
        {i.product === 'wayp' && <div><dt className="text-gray-400 text-xs">Usuarios en la licencia</dt><dd className="text-gray-900">{i.max_users ?? 2}</dd></div>}
        <div><dt className="text-gray-400 text-xs">Borrado previsto</dt><dd className={i.delete_after && i.license_kind === 'trial' ? 'text-red-600 font-medium' : 'text-gray-900'}>{i.delete_after && i.license_kind === 'trial' ? fmt(i.delete_after, true) : 'No'}</dd></div>
        {data.server && <div className="col-span-2"><dt className="text-gray-400 text-xs">Servidor</dt><dd className="text-gray-900 inline-flex items-center gap-1.5"><Server size={14} className="text-gray-400"/>{data.server.containers_running ?? 0} de {data.server.containers_total ?? 0} servicios en marcha · {data.server.disk_mb ?? 0} MB en disco{data.server.step && data.server.status !== 'ready' ? ` · paso «${data.server.step}»` : ''}</dd></div>}
        {i.client_id && <div className="col-span-2"><dt className="text-gray-400 text-xs">Cliente en factuIGN</dt><dd><Link to={`/clients/${i.client_id}`} className="text-[color:var(--primary)] hover:underline">Abrir su ficha y sus facturas</Link></dd></div>}
      </dl>

      {i.status !== 'deleted' && (
        <div className="flex flex-wrap gap-2 mb-2">
          {usable && <Btn icon={LogIn} onClick={() => act('enter', 'Se ha abierto su plataforma en otra pestaña. El acceso queda anotado en el historial.', { open: true })}>Entrar en su plataforma</Btn>}
          {alive && i.status !== 'provisioning' && <Btn icon={KeyRound} onClick={() => setPanel(panel === 'activate' ? '' : 'activate')}>Activar licencia</Btn>}
          {i.product === 'wayp' && alive && <Btn icon={Layers} onClick={() => setPanel(panel === 'plan' ? '' : 'plan')}>Cambiar plan</Btn>}
          {i.product === 'wayp' && alive && <Btn icon={Users} onClick={() => { setSeats(String(i.max_users ?? 2)); setPanel(panel === 'users' ? '' : 'users'); }}>Cambiar usuarios</Btn>}
          {['trial', 'expired'].includes(i.status) && i.license_kind === 'trial' && <Btn icon={CalendarPlus} onClick={() => setPanel(panel === 'extend' ? '' : 'extend')}>Ampliar prueba</Btn>}
          {['trial', 'active', 'expired'].includes(i.status) && <Btn icon={PauseCircle} onClick={() => act('suspend', 'Licencia desactivada: el cliente ve su instalación bloqueada. Sus datos se conservan.')}>Desactivar licencia</Btn>}
          {i.status === 'suspended' && <Btn icon={PlayCircle} onClick={() => act('resume', 'Licencia reactivada.')}>Reactivar licencia</Btn>}
          {['failed', 'waiting', 'pending_verification'].includes(i.status) && <Btn icon={RefreshCw} onClick={() => act('retry', 'Creación en marcha.')}>{i.status === 'failed' ? 'Reintentar' : 'Crear ahora'}</Btn>}
          {alive && i.status !== 'provisioning' && <Btn icon={AtSign} onClick={() => { setNewEmail(''); setPanel(panel === 'email' ? '' : 'email'); }}>Cambiar correo</Btn>}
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
      {panel === 'email' && (
        <form className="mt-3 p-4 rounded-xl border border-gray-200 bg-gray-50 flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); if (window.confirm(`¿Cambiar el correo del titular a ${newEmail.trim()}? Será también el correo con el que entra en su instalación.`)) act('email', 'Correo cambiado, también en su instalación. Se le ha enviado el acceso al correo nuevo.', { body: { email: newEmail.trim() } }); }}>
          <div className="flex-1 min-w-[14rem]"><label className="label" htmlFor="new-mail">Correo nuevo del titular</label><input id="new-mail" type="email" required className="input" value={newEmail} onChange={e => setNewEmail(e.target.value)} placeholder={i.email ?? ''}/></div>
          <button type="submit" disabled={run.isPending || !newEmail.trim()} className="btn-primary">Cambiar</button>
          <p className="text-xs text-gray-500 basis-full">Cambia el correo aquí y dentro de su instalación (el usuario con el que entra), y le envía el acceso a la dirección nueva. Su contraseña y sus datos no cambian.</p>
        </form>
      )}
      {panel === 'plan' && (
        <div className="mt-3 p-4 rounded-xl border border-gray-200 bg-gray-50">
          <p className="text-sm text-gray-700 mb-3">Plan actual: <strong>{i.plan_name}</strong>.</p>
          {i.plan === 'pedidos'
            ? <button type="button" disabled={run.isPending} className="btn-outline" onClick={() => { if (window.confirm('¿Pasar esta instalación al plan Wayp? Deja de tener Pedidos por WhatsApp (sus datos se conservan) y los usuarios bajan a los que incluye ese plan.')) act('plan', 'Plan cambiado a Wayp. La instalación recibe la licencia nueva en unos segundos.', { body: { plan: 'base' } }); }}>Pasar a Wayp (sin pedidos)</button>
            : <button type="button" disabled={run.isPending} className="btn-primary" onClick={() => { if (window.confirm('¿Pasar esta instalación al plan Wayp Pedidos? Se le abre Pedidos por WhatsApp y los usuarios suben a los que incluye ese plan.')) act('plan', 'Plan cambiado a Wayp Pedidos. La instalación recibe la licencia nueva en unos segundos.', { body: { plan: 'pedidos' } }); }}>Pasar a Wayp Pedidos</button>}
          <p className="text-xs text-gray-500 mt-3">El plan va dentro de la licencia: el cliente no puede cambiarlo. Si ya paga por Stripe, su cuota cambia sola a la del plan nuevo y la diferencia va en su próxima factura.</p>
        </div>
      )}
      {panel === 'users' && (
        <form className="mt-3 p-4 rounded-xl border border-gray-200 bg-gray-50 flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); act('users', 'Tope de usuarios cambiado. La instalación recibe la licencia nueva en unos segundos.', { body: { max_users: Number(seats) } }); }}>
          <div><label className="label" htmlFor="seat-n">Usuarios incluidos</label><input id="seat-n" type="number" min={1} max={500} className="input w-24" value={seats} onChange={e => setSeats(e.target.value)}/></div>
          <button type="submit" disabled={run.isPending} className="btn-primary">Guardar</button>
          <p className="text-xs text-gray-500 basis-full">El tope va dentro de la licencia. Si lo bajas por debajo de los usuarios que ya tiene, conserva los que hay pero no puede crear ni reactivar ninguno. Si ya paga por Stripe y el plan tiene precio de usuario adicional, su cuota cambia sola.</p>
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

interface PlanInfo { key: string; name: string; includes: string; default_users: number | null; suggested: { month: string; year: string; setup: string; extra: string }; stripe: boolean; available: boolean }
interface Price { plan?: string; included_users?: number | null; extra?: number | null; configured: boolean; can_setup?: boolean; webhook?: boolean; amount?: number; currency?: string; interval?: string; product?: string; year?: number | null; setup?: number; setup_yearly?: boolean }

const euros = (n: number | null | undefined, currency = 'EUR') => n == null ? '—' : `${n.toLocaleString('es-ES', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })} ${currency === 'EUR' ? '€' : currency}`;
const num = (v: string) => Number(v.replace(',', '.'));
const okAmount = (v: string, min: number) => v.trim() === '' || (Number.isFinite(num(v)) && num(v) >= min && num(v) <= 100000);

function PriceField({ id, label, value, onChange, placeholder, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string }) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs text-gray-500 mb-1">{label}</label>
      <input id={id} inputMode="decimal" className="input w-full" placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)}/>
      {hint && <p className="text-xs text-gray-400 mt-1">{hint}</p>}
    </div>
  );
}

function PriceCard({ product, plan }: { product?: ProductInfo; plan?: PlanInfo }) {
  const qc = useQueryClient();
  const pk = product?.key ?? 'oneway', pname = plan?.name ?? product?.name ?? 'OneWay', sug = { extra: '', ...(plan?.suggested ?? product?.suggested ?? { month: '99', year: '950', setup: '350' }) };
  const seats = !!product?.users, fid = `saas-${plan?.key ?? 'base'}`;
  const [extra, setExtra] = useState('');
  const key = ['saas-price', pk, plan?.key ?? 'base'], params = { product: pk, ...(plan ? { plan: plan.key } : {}) };
  const { data, error } = useQuery<Price>({ queryKey: key, queryFn: () => api.get('/saas/price', { params }).then(r => r.data), retry: false });
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [setup, setSetup] = useState('');
  const [done, setDone] = useState('');
  const clear = () => { setMonth(''); setYear(''); setSetup(''); setExtra(''); };
  const touch = (fn: (v: string) => void) => (v: string) => { fn(v); setDone(''); };
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.put('/saas/price', body, { params }).then(r => r.data as Price),
    onSuccess: p => { qc.setQueryData(key, p); clear(); setDone('Precios guardados.'); },
  });
  const prepare = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post('/saas/stripe-setup', body, { params }).then(r => r.data as Price),
    onSuccess: p => { qc.setQueryData(key, p); qc.invalidateQueries({ queryKey: ['saas'] }); clear(); setDone('Stripe está listo para cobrar.'); },
  });
  if (error || !data) return null;
  const title = <h2 className="font-semibold text-gray-900 flex items-center gap-2"><CreditCard size={16} style={{ color: 'var(--primary)' }}/>Precios de la suscripción de {pname}</h2>;

  // Stripe sin preparar: se crean el producto, las cuotas y el aviso de pagos con un clic.
  if (!data.configured || !data.webhook) {
    if (!data.configured && !data.can_setup) return null; // falta la clave de Stripe: lo dice «Puesta en marcha»
    const m = month || sug.month, y = year || sug.year, st = setup || sug.setup, ex = seats ? (extra || sug.extra) : '';
    const valid = data.configured || (m.trim() !== '' && okAmount(m, 1) && okAmount(y, 1) && okAmount(st, 0) && okAmount(ex, 1));
    return (
      <section className="card p-5 mb-5">
        {title}
        <p className="text-sm text-gray-600 mt-1">{data.configured ? 'Falta conectar el aviso de pagos de Stripe: sin él, un pago no activa la licencia.' : 'Todavía no se puede cobrar en línea. Indica los precios y se crea todo en tu cuenta de Stripe.'}</p>
        <form className="mt-4" onSubmit={e => { e.preventDefault(); if (valid && window.confirm(data.configured ? '¿Crear en tu cuenta de Stripe el aviso de pagos hacia este programa?' : `¿Crear en tu cuenta de Stripe el producto «${pname}» con ${m} al mes y ${y} al año, y el aviso de pagos? Se hace en la cuenta de Stripe que tienes conectada.`)) prepare.mutate({ amount: m, year: y, setup: st, extra: ex }); }}>
          {!data.configured && (
            <div className={`grid ${seats ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-3 mb-4`}>
              <PriceField id={`${fid}-m`} label="Cuota al mes" value={month} onChange={touch(setMonth)} placeholder={sug.month}/>
              <PriceField id={`${fid}-y`} label="Cuota al año" value={year} onChange={touch(setYear)} placeholder={sug.year} hint="Vacío = sin pago anual"/>
              <PriceField id={`${fid}-s`} label="Configuración inicial (una vez)" value={setup} onChange={touch(setSetup)} placeholder={sug.setup} hint="0 = no se cobra"/>
              {seats && <PriceField id={`${fid}-e`} label="Usuario adicional al mes" value={extra} onChange={touch(setExtra)} placeholder={sug.extra} hint="Vacío = no se cobra"/>}
            </div>
          )}
          <button type="submit" disabled={!valid || prepare.isPending} className="btn-primary">{prepare.isPending ? <Loader2 size={16} className="animate-spin"/> : <CreditCard size={16}/>} Preparar Stripe</button>
        </form>
        {prepare.error && <p className="text-sm text-red-700 mt-3" role="alert">{errorText(prepare.error)}</p>}
      </section>
    );
  }

  const cur = data.currency;
  const changed = month.trim() !== '' || year.trim() !== '' || setup.trim() !== '' || extra.trim() !== '';
  const valid = changed && okAmount(month, 1) && okAmount(year, 1) && okAmount(setup, 0) && okAmount(extra, 1);
  const saving = data.year && data.amount ? Math.round((1 - data.year / (data.amount * 12)) * 100) : 0;
  return (
    <section className="card p-5 mb-5">
      {title}
      {plan && <p className="text-sm text-gray-600 mt-1">{plan.includes}</p>}
      <div className={`grid ${seats ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-4 mt-3`}>
        <div><p className="text-xs text-gray-500">Al mes</p><p className="text-2xl font-bold text-gray-900">{euros(data.amount, cur)}</p></div>
        <div><p className="text-xs text-gray-500">Al año</p><p className="text-2xl font-bold text-gray-900">{euros(data.year, cur)}</p>{data.year ? <p className="text-xs text-gray-500">{saving > 0 ? `${saving} % menos que mes a mes` : 'Sin descuento sobre el mensual'}</p> : <p className="text-xs text-gray-500">Sin pago anual: solo se ofrece el mensual</p>}</div>
        <div><p className="text-xs text-gray-500">Configuración inicial</p><p className="text-2xl font-bold text-gray-900">{data.setup ? euros(data.setup, cur) : 'No se cobra'}</p>{!!data.setup && <p className="text-xs text-gray-500">Una vez, al contratar</p>}</div>
        {seats && <div><p className="text-xs text-gray-500">Usuario adicional</p><p className="text-2xl font-bold text-gray-900">{data.extra ? `${euros(data.extra, cur)}` : 'No se cobra'}</p><p className="text-xs text-gray-500">{data.included_users} incluidos{data.extra ? ' · al mes por cada uno de más' : ''}</p></div>}
      </div>
      <form className="mt-5 pt-4 border-t border-gray-100" onSubmit={e => { e.preventDefault(); if (valid && window.confirm('¿Guardar los precios nuevos? Se aplican a quien contrate a partir de ahora.')) save.mutate({ amount: month, year, setup, extra }); }}>
        <div className={`grid ${seats ? 'sm:grid-cols-5' : 'sm:grid-cols-4'} gap-3 items-start`}>
          <PriceField id={`${fid}-m`} label="Cuota nueva al mes" value={month} onChange={touch(setMonth)} placeholder={String(data.amount ?? '')}/>
          <PriceField id={`${fid}-y`} label="Cuota nueva al año" value={year} onChange={touch(setYear)} placeholder={data.year ? String(data.year) : 'Sin pago anual'}/>
          <PriceField id={`${fid}-s`} label="Configuración inicial" value={setup} onChange={touch(setSetup)} placeholder={String(data.setup ?? 0)} hint="0 = no se cobra"/>
          {seats && <PriceField id={`${fid}-e`} label="Usuario adicional" value={extra} onChange={touch(setExtra)} placeholder={data.extra ? String(data.extra) : 'No se cobra'} hint="Al mes; al año, ×12"/>}
          <div className="sm:pt-5"><button type="submit" disabled={!valid || save.isPending} className="btn-primary w-full justify-center">{save.isPending ? <Loader2 size={16} className="animate-spin"/> : null} Guardar precios</button></div>
        </div>
      </form>
      {!!data.setup && !!data.year && (
        <label className="flex items-center gap-2 text-sm text-gray-700 mt-4">
          <input type="checkbox" checked={!!data.setup_yearly} disabled={save.isPending} onChange={e => save.mutate({ setup_yearly: e.target.checked })}/>
          Cobrar la configuración inicial también a quien paga al año
        </label>
      )}
      <p className="text-xs text-gray-500 mt-3">Los precios nuevos se cobran a quien contrate desde ahora. Quien ya está suscrito sigue pagando lo que contrató.</p>
      {done && <p className="text-sm text-emerald-700 mt-2" role="status">{done}</p>}
      {save.error && <p className="text-sm text-red-700 mt-2" role="alert">{errorText(save.error)}</p>}
    </section>
  );
}

export default function SaasPage() {
  const { data, isLoading, error } = useQuery<Overview>({ queryKey: ['saas'], queryFn: () => api.get('/saas').then(r => r.data), refetchInterval: 30000, retry: false });
  const [open, setOpen] = useState<string | null>(null);
  const [modal, setModal] = useState<'' | 'new' | 'form'>('');
  const [filter, setFilter] = useState<'live' | 'all'>('live');
  const [tab, setTab] = useState<ProductKey>(() => (localStorage.getItem('saas_product') === 'wayp' ? 'wayp' : 'oneway'));
  const pick = (k: ProductKey) => { setTab(k); localStorage.setItem('saas_product', k); };

  if (error) return <div className="p-6"><div className="card p-5 text-sm text-red-700" role="alert">{errorText(error)}</div></div>;
  const products = data?.products ?? [];
  const product = products.find(p => p.key === tab);
  const everything = data?.instances ?? [];
  const all = everything.filter(i => (i.product ?? 'oneway') === tab);
  const rows = filter === 'live' ? all.filter(i => i.status !== 'deleted') : all;
  const count = (s: string[]) => all.filter(i => s.includes(i.status)).length;
  const live = (k: ProductKey) => everything.filter(i => (i.product ?? 'oneway') === k && !['deleted'].includes(i.status)).length;
  const ready = product ? product.ready : (!!data && data.setup.table && data.setup.license_key && data.setup.provisioner && !!data.setup.domain);
  const cap = product ? product.capacity : data?.capacity;
  const provOn = product ? product.provisioner : data?.setup.provisioner;
  const trialDays = product?.trial_days ?? data?.setup.trial_days ?? 14;

  return (
    <div className="p-6">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Licencias</h1>
          <p className="text-sm text-gray-500 mt-0.5">Instalaciones de clientes: pruebas de {trialDays} días y suscripciones</p>
        </div>
        <div className="flex gap-2">
          {tab === 'oneway' && <button type="button" onClick={() => setModal('form')} disabled={!ready} className="btn-outline"><Code2 size={16}/> Formulario para la web</button>}
          <button type="button" onClick={() => setModal('new')} disabled={!ready} className="btn-primary"><Plus size={16}/> Nueva instalación</button>
        </div>
      </div>

      {products.length > 1 && (
        <div className="flex gap-2 mb-5" role="tablist" aria-label="Producto">
          {products.map(p => (
            <button key={p.key} type="button" role="tab" aria-selected={tab === p.key} onClick={() => pick(p.key)}
              className={`text-sm px-4 py-2 rounded-xl border inline-flex items-center gap-2 ${tab === p.key ? 'font-semibold text-white border-transparent' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`} style={tab === p.key ? { background: 'var(--primary)' } : undefined}>
              {p.name}
              <span className={`text-xs px-1.5 py-0.5 rounded-full ${tab === p.key ? 'bg-white/25' : 'bg-gray-100 text-gray-500'}`}>{live(p.key)}</span>
              {!p.ready && <span className={`text-xs ${tab === p.key ? 'text-white/80' : 'text-amber-600'}`}>sin configurar</span>}
            </button>
          ))}
        </div>
      )}

      {data && <Setup s={data.setup} product={product}/>}
      {product?.plans?.length && !product.plans_table && product.table && (
        <div className="card p-4 mb-5 text-sm text-amber-800 bg-amber-50 border border-amber-200 flex gap-2" role="status"><ShieldCheck size={16} className="shrink-0 mt-0.5"/><span>Para vender el plan <strong>Wayp Pedidos</strong> falta pegar en Supabase la migración <strong>040_saas_planes.sql</strong>. Hasta entonces todas las instalaciones de Wayp son del plan Wayp, sin pedidos.</span></div>
      )}
      {data?.setup.table && (product?.plans?.length
        ? product.plans.filter(pl => pl.available).map(pl => <PriceCard key={`${tab}-${pl.key}`} product={product} plan={pl}/>)
        : <PriceCard key={tab} product={product}/>)}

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
          </>) : <p className="text-sm text-gray-400 mt-1">{provOn ? 'No responde' : 'Sin configurar'}</p>}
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
            {!isLoading && rows.length === 0 && <tr><td colSpan={5} className="px-4 py-10 text-center text-gray-400">{tab === 'wayp' ? (ready ? 'Todavía no hay instalaciones de Wayp. Crea la primera con «Nueva instalación».' : 'Todavía no hay instalaciones de Wayp. Cuando el servidor de Wayp esté instalado y configurado, se dan de alta desde aquí.') : 'Todavía no hay instalaciones. Pega el formulario en tu web o crea una a mano.'}</td></tr>}
            {rows.map(i => (
              <tr key={i.id} className="border-b border-gray-50 last:border-0 hover:bg-gray-50 cursor-pointer" onClick={() => setOpen(i.id)}>
                <td className="px-4 py-3">
                  <button type="button" className="text-left" onClick={e => { e.stopPropagation(); setOpen(i.id); }}>
                    <span className="block font-medium text-gray-900">{i.company || (i.status === 'deleted' ? 'Instalación borrada' : i.slug)}{i.plan === 'pedidos' && <span className="ml-2 align-middle text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-gray-900 text-white">Pedidos</span>}</span>
                    <span className="block text-xs text-gray-500">{i.name}{i.email ? ` · ${i.email}` : ''}{i.mail_bounced && <span className="ml-2 text-red-600 font-semibold">El correo no llega</span>}</span>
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
      {modal === 'new' && <NewInstance product={product} onClose={() => setModal('')}/>}
      {modal === 'form' && data && <FormSnippet url={data.setup.form_url} onClose={() => setModal('')}/>}
    </div>
  );
}
