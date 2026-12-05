import { useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatCurrency } from '@/lib/utils';
import { ShieldCheck, ShieldAlert, FileKey, Upload, Send, RefreshCw, Loader2, AlertTriangle, CheckCircle2, Clock, XCircle, Link2, ScrollText, ChevronDown, Trash2 } from 'lucide-react';

interface Cert { subject: string; nif: string | null; issuer: string; valid_to: string; seal: boolean; days_left: number; expired: boolean }
interface Status {
  enabled: boolean; env: 'test' | 'prod';
  system: { name: string; version: string; producer: string };
  company: { name: string; nif: string; nif_valid: boolean; country: string };
  certificate: Cert | null; certificate_matches: boolean | null;
  records: number; pending: number; rejected: number; with_errors: number;
  chain: { ok: boolean; count: number; broken_at: number | null; reason: string | null };
}
interface Rec { id: string; seq: number; kind: 'alta' | 'anulacion'; invoice_number: string; invoice_date: string; total: string | null; status: string; superseded: boolean; tries: number; sent_at: string | null; last_error: string | null; env: string }

const errorText = (e: any) => { const m = e?.response?.data?.message; return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido completar. Inténtalo de nuevo.'); };
const KEY = ['verifactu-status'];

const STATE: Record<string, { label: string; cls: string; Icon: any }> = {
  pending:              { label: 'Pendiente de envío', cls: 'bg-amber-50 text-amber-700',     Icon: Clock },
  accepted:             { label: 'Registrada',         cls: 'bg-emerald-50 text-emerald-700', Icon: CheckCircle2 },
  accepted_with_errors: { label: 'Aceptada con errores', cls: 'bg-orange-50 text-orange-700', Icon: AlertTriangle },
  rejected:             { label: 'Rechazada',          cls: 'bg-red-50 text-red-700',         Icon: XCircle },
};
export function VerifactuBadge({ status, title }: { status: string; title?: string }) {
  const s = STATE[status]; if (!s) return null;
  return <span title={title} className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${s.cls}`}><s.Icon size={11} aria-hidden="true"/>{s.label}</span>;
}

function Card({ title, desc, Icon, children, right }: any) {
  return (
    <div className="card p-6 space-y-4">
      <div className="border-b border-gray-100 pb-4 flex items-start justify-between gap-4">
        <div className="flex gap-3">
          <Icon size={20} className="shrink-0 mt-0.5" style={{ color: 'var(--primary)' }} aria-hidden="true"/>
          <div>
            <h3 className="font-semibold text-gray-900">{title}</h3>
            {desc && <p className="text-sm text-gray-500 mt-0.5">{desc}</p>}
          </div>
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}
const Notice = ({ tone = 'amber', children }: { tone?: 'amber' | 'red' | 'emerald' | 'blue'; children: any }) => {
  const cls = { amber: 'bg-amber-50 text-amber-800 border-amber-100', red: 'bg-red-50 text-red-700 border-red-100', emerald: 'bg-emerald-50 text-emerald-800 border-emerald-100', blue: 'bg-blue-50 text-blue-800 border-blue-100' }[tone];
  return <div className={`flex gap-2 items-start text-sm px-4 py-3 rounded-xl border ${cls}`}>{children}</div>;
};

// ── Activación y estado ────────────────────────────────────────
function StateCard({ st }: { st: Status }) {
  const qc = useQueryClient();
  const [env, setEnv] = useState<'test' | 'prod'>(st.env);
  const set = (data: Status) => { qc.setQueryData(KEY, data); qc.invalidateQueries({ queryKey: ['company'] }); qc.invalidateQueries({ queryKey: ['invoices'] }); };
  const configure = useMutation({ mutationFn: (d: any) => api.put('/verifactu/settings', d).then(r => r.data), onSuccess: set });
  const send = useMutation({ mutationFn: () => api.post('/verifactu/send').then(r => r.data), onSuccess: (r) => { set(r.status); qc.invalidateQueries({ queryKey: ['verifactu-records'] }); } });
  const locked = st.records > 0;
  const activate = () => {
    const real = env === 'prod';
    if (!confirm(`Vas a activar Veri*factu en el entorno ${real ? 'REAL' : 'de pruebas'}.\n\nDesde ahora cada factura que emitas recibe su número al emitirla, se registra y se envía a la Agencia Tributaria, y no se podrá modificar ni borrar: solo rectificar o anular.\n\n${real ? 'Cuando emitas la primera factura ya no se podrá apagar ni cambiar de entorno.' : 'En pruebas las facturas no tienen validez: úsalo solo con datos inventados. Para pasar después a real hará falta una instalación sin facturas de prueba.'}\n\n¿Continuar?`)) return;
    configure.mutate({ enabled: true, env });
  };
  return (
    <Card Icon={st.enabled ? ShieldCheck : ShieldAlert} title="Veri*factu"
      desc="Registro de cada factura con huella encadenada, código QR y envío a la Agencia Tributaria (Real Decreto 1007/2023)."
      right={<span className={`text-xs font-semibold px-2.5 py-1 rounded-full whitespace-nowrap ${st.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>{st.enabled ? `Activo · ${st.env === 'prod' ? 'real' : 'pruebas'}` : 'Apagado'}</span>}>
      {!st.company.nif_valid && (
        <Notice><AlertTriangle size={16} className="shrink-0 mt-0.5"/><span>Falta un NIF válido de tu empresa. Ponlo en <strong>Configuración → Empresa</strong> antes de activar.</span></Notice>
      )}
      {st.enabled && !st.certificate && (
        <Notice tone="red"><AlertTriangle size={16} className="shrink-0 mt-0.5"/><span>Sin certificado las facturas se registran pero <strong>no se envían</strong>. Súbelo más abajo.</span></Notice>
      )}
      {!st.chain.ok && (
        <Notice tone="red"><XCircle size={16} className="shrink-0 mt-0.5"/><span>La cadena de registros no es correcta a partir del registro {st.chain.broken_at}: {st.chain.reason} Contacta con soporte.</span></Notice>
      )}

      {st.enabled ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: 'Registros', value: st.records, tone: 'text-gray-900' },
              { label: 'Pendientes de envío', value: st.pending, tone: st.pending ? 'text-amber-600' : 'text-gray-900' },
              { label: 'Rechazados', value: st.rejected, tone: st.rejected ? 'text-red-600' : 'text-gray-900' },
              { label: 'Aceptados con errores', value: st.with_errors, tone: st.with_errors ? 'text-orange-600' : 'text-gray-900' },
            ].map(k => (
              <div key={k.label} className="rounded-xl border border-gray-100 bg-gray-50/60 px-4 py-3">
                <div className={`text-2xl font-bold font-mono ${k.tone}`}>{k.value}</div>
                <div className="text-xs text-gray-500 mt-0.5">{k.label}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {st.chain.ok && st.records > 0 && <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700"><Link2 size={15}/> Cadena comprobada: los {st.chain.count} registros están íntegros</span>}
            <div className="flex-1"/>
            {!locked && <button className="btn-ghost text-sm" disabled={configure.isPending} onClick={() => confirm('¿Apagar Veri*factu? Todavía no hay ninguna factura registrada.') && configure.mutate({ enabled: false })}>Apagar</button>}
            <button className="btn-ghost text-sm" disabled={send.isPending || !st.pending} onClick={() => send.mutate()}>
              {send.isPending ? <Loader2 size={14} className="animate-spin"/> : <Send size={14}/>} Enviar ahora
            </button>
          </div>
          {send.data && !send.data.sent && send.data.reason && <p className="text-xs text-gray-500">{send.data.reason}</p>}
          {send.data?.sent > 0 && <p className="text-xs text-emerald-600">{send.data.sent} registro{send.data.sent !== 1 ? 's' : ''} aceptado{send.data.sent !== 1 ? 's' : ''}.</p>}
        </>
      ) : (
        <div className="space-y-4">
          <div>
            <p className="label">Entorno</p>
            <div className="grid sm:grid-cols-2 gap-3">
              {([['test', 'Pruebas', 'Para probar con facturas inventadas. No tienen validez y se envían al entorno de pruebas de la Agencia Tributaria.'], ['prod', 'Real', 'Tus facturas de verdad. Necesita el certificado y no se puede deshacer una vez emitida la primera factura.']] as const).map(([v, label, text]) => (
                <button key={v} type="button" onClick={() => setEnv(v)} aria-pressed={env === v}
                  className={`text-left rounded-xl border p-4 transition-colors ${env === v ? 'border-[var(--primary)] bg-[var(--primary-light)]' : 'border-gray-200 hover:border-gray-300 bg-white/60'}`}>
                  <div className="font-semibold text-sm text-gray-900">{label}</div>
                  <div className="text-xs text-gray-500 mt-1">{text}</div>
                </button>
              ))}
            </div>
          </div>
          <button className="btn-primary" disabled={configure.isPending || !st.company.nif_valid} onClick={activate}>
            {configure.isPending ? <Loader2 size={15} className="animate-spin"/> : <ShieldCheck size={15}/>} Activar Veri*factu
          </button>
        </div>
      )}
      {(configure.isError || send.isError) && <p className="text-sm text-red-600">{errorText(configure.error ?? send.error)}</p>}
    </Card>
  );
}

// ── Certificado ────────────────────────────────────────────────
function CertCard({ st }: { st: Status }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [seal, setSeal] = useState(false);
  const upload = useMutation({
    mutationFn: async () => {
      const data = await new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => ko(new Error('No se ha podido leer el fichero')); r.readAsDataURL(file!); });
      return api.post('/verifactu/certificate', { file: data, password, seal }).then(r => r.data);
    },
    onSuccess: (data) => { qc.setQueryData(KEY, data); setFile(null); setPassword(''); if (fileRef.current) fileRef.current.value = ''; },
  });
  const remove = useMutation({ mutationFn: () => api.delete('/verifactu/certificate').then(r => r.data), onSuccess: (data) => qc.setQueryData(KEY, data) });
  const c = st.certificate;
  return (
    <Card Icon={FileKey} title="Certificado electrónico"
      desc="El certificado de tu empresa (o de quien presenta por ti) con el que se identifican los envíos ante la Agencia Tributaria.">
      {c ? (
        <div className="rounded-xl border border-gray-100 bg-gray-50/60 p-4 flex flex-wrap items-start gap-4">
          <div className="flex-1 min-w-[220px]">
            <div className="font-semibold text-sm text-gray-900">{c.subject}</div>
            <div className="text-xs text-gray-500 mt-1">{c.nif ? `NIF ${c.nif} · ` : ''}Emitido por {c.issuer || 'entidad desconocida'}{c.seal ? ' · Sello electrónico' : ''}</div>
            <div className={`text-xs mt-1 font-medium ${c.expired ? 'text-red-600' : c.days_left <= 30 ? 'text-amber-600' : 'text-emerald-700'}`}>
              {c.expired ? 'Caducado' : `Válido hasta el ${new Date(c.valid_to).toLocaleDateString('es-ES')} (quedan ${c.days_left} días)`}
            </div>
          </div>
          {!(st.enabled && st.env === 'prod') && (
            <button className="btn-ghost text-xs" disabled={remove.isPending} onClick={() => confirm('¿Quitar el certificado?') && remove.mutate()}><Trash2 size={13}/> Quitar</button>
          )}
        </div>
      ) : <p className="text-sm text-gray-500">Todavía no hay ningún certificado.</p>}
      {c && st.certificate_matches === false && (
        <Notice><AlertTriangle size={16} className="shrink-0 mt-0.5"/><span>El certificado es de <strong>{c.nif}</strong> y tu empresa es <strong>{st.company.nif}</strong>. Solo vale si esa persona o entidad está autorizada a presentar por tu empresa.</span></Notice>
      )}

      <div className="grid sm:grid-cols-2 gap-4 pt-1">
        <div>
          <label className="label" htmlFor="vf-cert">{c ? 'Sustituir por otro (.p12 o .pfx)' : 'Fichero del certificado (.p12 o .pfx)'}</label>
          <input id="vf-cert" ref={fileRef} type="file" accept=".p12,.pfx,application/x-pkcs12" className="input text-sm" onChange={e => setFile(e.target.files?.[0] ?? null)}/>
        </div>
        <div>
          <label className="label" htmlFor="vf-pass">Contraseña del certificado</label>
          <input id="vf-pass" type="password" autoComplete="off" className="input" value={password} onChange={e => setPassword(e.target.value)}/>
        </div>
      </div>
      <label className="inline-flex items-center gap-2 text-sm text-gray-700 cursor-pointer select-none">
        <input type="checkbox" className="w-4 h-4 accent-[var(--primary)]" checked={seal} onChange={e => setSeal(e.target.checked)}/> Es un certificado de sello electrónico
      </label>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={!file || upload.isPending} onClick={() => upload.mutate()}>
          {upload.isPending ? <Loader2 size={15} className="animate-spin"/> : <Upload size={15}/>} Subir certificado
        </button>
        {upload.isSuccess && <span className="text-sm text-emerald-600 inline-flex items-center gap-1"><CheckCircle2 size={14}/> Certificado guardado</span>}
      </div>
      {(upload.isError || remove.isError) && <p className="text-sm text-red-600">{errorText(upload.error ?? remove.error)}</p>}
      <p className="text-xs text-gray-400">Se guarda solo en tu instalación. La contraseña no se conserva y el certificado no se puede descargar desde aquí.</p>
    </Card>
  );
}

// ── Registros ──────────────────────────────────────────────────
function RecordsCard() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery<{ data: Rec[]; total: number; page_size: number }>({
    queryKey: ['verifactu-records', filter, page],
    queryFn: () => api.get('/verifactu/records', { params: { status: filter || undefined, page } }).then(r => r.data),
  });
  const resubmit = useMutation({
    mutationFn: (id: string) => api.post(`/verifactu/records/${id}/resubmit`).then(r => r.data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['verifactu-records'] }); qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e) => alert(errorText(e)),
  });
  const rows = data?.data ?? []; const total = data?.total ?? 0; const size = data?.page_size ?? 50;
  return (
    <Card Icon={Link2} title="Registros de facturación" desc="Uno por cada factura emitida o anulada, en el orden en que se generaron."
      right={
        <select className="input text-sm shrink-0" style={{ width: 'auto' }} value={filter} onChange={e => { setFilter(e.target.value); setPage(1); }} aria-label="Filtrar registros">
          <option value="">Todos</option><option value="attention">Necesitan corrección</option><option value="pending">Pendientes de envío</option><option value="accepted">Registrados</option>
        </select>
      }>
      <div className="overflow-x-auto -mx-2">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs font-semibold text-gray-500 uppercase">
            {['N.º', 'Tipo', 'Factura', 'Fecha', 'Importe', 'Estado', ''].map(h => <th key={h} className="px-2 py-2">{h}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-gray-50">
            {isLoading ? <tr><td colSpan={7} className="px-2 py-6 text-center text-gray-400"><Loader2 size={18} className="animate-spin inline"/></td></tr>
              : rows.length === 0 ? <tr><td colSpan={7} className="px-2 py-8 text-center text-gray-400">Sin registros</td></tr>
              : rows.map(r => {
                const fixable = !r.superseded && ['rejected', 'accepted_with_errors'].includes(r.status);
                return (
                  <tr key={r.id} className={r.superseded ? 'opacity-50' : ''}>
                    <td className="px-2 py-2.5 font-mono text-xs text-gray-500">{r.seq}</td>
                    <td className="px-2 py-2.5">{r.kind === 'alta' ? 'Alta' : 'Anulación'}</td>
                    <td className="px-2 py-2.5 font-mono font-semibold whitespace-nowrap">{r.invoice_number}</td>
                    <td className="px-2 py-2.5 text-gray-500 whitespace-nowrap">{r.invoice_date.split('-').reverse().join('/')}</td>
                    <td className="px-2 py-2.5 font-mono">{r.total != null ? formatCurrency(Number(r.total), 'EUR') : ''}</td>
                    <td className="px-2 py-2.5">
                      {r.superseded ? <span className="text-xs text-gray-500">Corregido por otro registro</span> : <VerifactuBadge status={r.status}/>}
                      {r.last_error && !r.superseded && <div className="text-xs text-red-600 mt-1 max-w-md">{r.last_error}</div>}
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      {fixable && (
                        <button className="btn-ghost text-xs py-1 px-2.5" disabled={resubmit.isPending}
                          onClick={() => confirm(`Antes de volver a enviar, corrige en la ficha del cliente o de tu empresa el dato que indica el error.\n\nSe creará un registro nuevo de corrección para ${r.invoice_number}. ¿Continuar?`) && resubmit.mutate(r.id)}>
                          <RefreshCw size={12}/> <span className="whitespace-nowrap">Volver a enviar</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
      {total > size && (
        <div className="flex items-center justify-between pt-2">
          <p className="text-xs text-gray-500">{(page - 1) * size + 1}–{Math.min(page * size, total)} de {total}</p>
          <div className="flex gap-2">
            <button disabled={page === 1} onClick={() => setPage(p => p - 1)} className="btn-ghost text-xs py-1 px-3 disabled:opacity-40">Anterior</button>
            <button disabled={page * size >= total} onClick={() => setPage(p => p + 1)} className="btn-ghost text-xs py-1 px-3 disabled:opacity-40">Siguiente</button>
          </div>
        </div>
      )}
    </Card>
  );
}

// ── Declaración responsable ────────────────────────────────────
function DeclarationCard() {
  const [open, setOpen] = useState(false);
  const { data } = useQuery<{ draft: boolean; title: string; sections: { id: string; label: string; text: string }[] }>({
    queryKey: ['verifactu-declaration'], queryFn: () => api.get('/verifactu/declaration').then(r => r.data), enabled: open, staleTime: Infinity,
  });
  return (
    <div className="card p-6">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-center gap-3 text-left bg-transparent border-none cursor-pointer">
        <ScrollText size={20} style={{ color: 'var(--primary)' }} aria-hidden="true"/>
        <div className="flex-1">
          <h3 className="font-semibold text-gray-900">Declaración responsable del programa</h3>
          <p className="text-sm text-gray-500 mt-0.5">El documento en el que el fabricante certifica que el programa cumple el reglamento.</p>
        </div>
        <ChevronDown size={18} className={`text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`}/>
      </button>
      {open && data && (
        <div className="mt-5 pt-5 border-t border-gray-100 space-y-4">
          {data.draft && <Notice tone="blue"><AlertTriangle size={16} className="shrink-0 mt-0.5"/><span>Borrador: el fabricante la suscribirá cuando termine la validación con la Agencia Tributaria.</span></Notice>}
          <h4 className="font-bold text-gray-900 uppercase text-sm tracking-wide">{data.title}</h4>
          <dl className="space-y-3">
            {data.sections.map(s => (
              <div key={s.id}>
                <dt className="text-xs font-semibold text-gray-500">{s.id}) {s.label}</dt>
                <dd className="text-sm text-gray-800 whitespace-pre-line mt-0.5">{s.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}

export default function VerifactuSection() {
  const { data: st, isLoading, isError, error } = useQuery<Status>({ queryKey: KEY, queryFn: () => api.get('/verifactu/status').then(r => r.data) });
  if (isLoading) return <div className="card p-6 text-sm text-gray-400"><Loader2 size={18} className="animate-spin inline mr-2"/>Cargando…</div>;
  if (isError || !st) return <div className="card p-6 text-sm text-red-600">{errorText(error)}</div>;
  return (
    <div className="space-y-6">
      <StateCard st={st}/>
      <CertCard st={st}/>
      {(st.enabled || st.records > 0) && <RecordsCard/>}
      <DeclarationCard/>
    </div>
  );
}
