import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Loader2, Plus, Trash2, X, Mail, MessageCircle, Send, Pause, Play, AlertTriangle, CheckCircle2, Info, MousePointerClick, Reply, Ban, Clock } from 'lucide-react';

type When = 'siempre' | 'clic' | 'sin_clic';
interface Step { id?: string; channel: 'email' | 'whatsapp'; wait_days: number; when: When; subject: string; body: string; template: string; params: string[] }
interface Sequence { steps: Step[]; link: string; link_text: string; daily_limit: number; paused: boolean }
interface Person { id: string; name: string; city: string; stage: string; state: 'activo' | 'terminado' | 'parado'; next_at: string | null; sent: number; last_sent_at: string | null; opened_approx: boolean; clicked_at: string | null; replied_at: string | null; replied_via: string | null; stopped_reason: string; error: string; skipped: string[] }
interface SeqData {
  campaign: { id: string; name: string }; sequence: Sequence; in_window: boolean; smtp: boolean;
  summary: { total: number; active: number; finished: number; stopped: number; emails: number; whatsapps: number; opened_approx: number; clicked: number; replied: number; unsubscribed: number; errors: number };
  templates: { name: string; params: number; text: string }[]; templates_error: string; people: Person[];
  candidates: { total: number; with_email: number; wa_consent: number };
}
interface Preview {
  campaign: string; will: number; people: { id: string; name: string; to: string }[]; excluded: { name: string; reason: string }[];
  preview_for: string; preview: { n: number; channel: string; when: string; cond: string; subject: string; text: string }[]; daily_limit: number; paused: boolean; done: boolean; note: string;
}

const errText = (e: any) => String(e?.response?.data?.message ?? e?.message ?? 'No se ha podido hacer.');
const fmtWhen = (iso: string | null) => iso ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const STOP: Record<string, string> = { respuesta: 'Ha respondido', baja: 'Se dio de baja', cerrado: 'Negocio cerrado en la lista', manual: 'Parado a mano', error: 'Fallo de envío' };
const newStep = (first: boolean): Step => ({ channel: 'email', wait_days: first ? 0 : 3, when: 'siempre', subject: '', body: '', template: '', params: [] });

/** Vista previa y confirmación antes de meter negocios en la secuencia. Nada sale sin pulsar el botón final. */
export function EnrollModal({ campaignId, body, onClose }: { campaignId: string; body: { ids?: string[]; stage?: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery<Preview>({
    queryKey: ['prospecting-enroll-preview', campaignId, body], queryFn: () => api.post(`/prospecting/campaigns/${campaignId}/sequence/enroll`, body).then(r => r.data), retry: false, gcTime: 0,
  });
  const go = useMutation({
    mutationFn: () => api.post(`/prospecting/campaigns/${campaignId}/sequence/enroll`, { ...body, confirm: true }).then(r => r.data as Preview),
    onSuccess: () => { ['prospecting-sequence', 'prospecting-leads', 'prospecting-route'].forEach(k => qc.invalidateQueries({ queryKey: [k] })); },
  });
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-label="Meter en la secuencia">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-900">Antes de enviar</h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar"><X size={18}/></button>
        </div>
        <div className="p-6 space-y-4 text-sm">
          {isLoading && <Loader2 className="animate-spin text-gray-400 mx-auto"/>}
          {error && <p className="text-red-600">{errText(error)}</p>}
          {go.isSuccess && (
            <>
              <p className="text-emerald-700 flex gap-2"><CheckCircle2 size={16} className="flex-shrink-0 mt-0.5"/> {go.data.will} {go.data.will === 1 ? 'negocio ha entrado' : 'negocios han entrado'} en la secuencia. {go.data.note}</p>
              <div className="flex justify-end"><button type="button" className="btn-primary" onClick={onClose}>Cerrar</button></div>
            </>
          )}
          {data && !go.isSuccess && (
            <>
              {data.will === 0
                ? <p className="text-gray-700">Ningún negocio puede entrar en la secuencia.</p>
                : <p className="text-gray-800">Van a recibir los mensajes <b>{data.will}</b> {data.will === 1 ? 'negocio' : 'negocios'} (como mucho {data.daily_limit} envíos al día):</p>}
              {data.will > 0 && <ul className="pl-4 list-disc text-gray-700 max-h-32 overflow-y-auto">{data.people.map(p => <li key={p.id}>{p.name}{p.to ? <span className="text-gray-400"> · {p.to}</span> : null}</li>)}</ul>}
              {data.excluded.length > 0 && (
                <details className="text-gray-600">
                  <summary className="cursor-pointer text-gray-500">Se quedan fuera: {data.excluded.length}</summary>
                  <ul className="mt-1 pl-4 list-disc">{data.excluded.map((e, i) => <li key={i}>{e.name}: {e.reason}</li>)}</ul>
                </details>
              )}
              {data.will > 0 && (
                <>
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Así le saldrían a {data.preview_for}</p>
                  <div className="space-y-3">
                    {data.preview.map(p => (
                      <div key={p.n} className="rounded-lg border border-gray-200 p-3">
                        <p className="text-xs text-gray-500">{p.n}. {p.channel === 'email' ? 'Correo' : 'WhatsApp'} · {p.when}{p.cond ? ` · ${p.cond}` : ''}</p>
                        {p.subject && <p className="font-medium text-gray-900 mt-1">{p.subject}</p>}
                        <p className="text-gray-700 whitespace-pre-wrap mt-1">{p.text}</p>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3 flex gap-2"><AlertTriangle size={14} className="flex-shrink-0 mt-0.5"/> El correo comercial a quien no lo ha pedido exige permiso previo. Lo seguro es enviarlo a negocios con los que ya has hablado. {data.note}</p>
                  {data.paused && <p className="text-xs text-amber-800">La secuencia está en pausa: entrarán, pero no saldrá nada hasta que la reanudes.</p>}
                </>
              )}
              {go.isError && <p className="text-red-600">{errText(go.error)}</p>}
              <div className="flex justify-end gap-2">
                <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
                {data.will > 0 && <button type="button" className="btn-primary" disabled={go.isPending} onClick={() => go.mutate()}>{go.isPending ? <Loader2 size={15} className="animate-spin"/> : <Send size={15}/>} Enviar a {data.will} {data.will === 1 ? 'negocio' : 'negocios'}</button>}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SequenceTab({ ready, campaigns, campaignId, setCampaignId }: { ready: boolean; campaigns: { id: string; name: string }[]; campaignId: string; setCampaignId: (v: string) => void }) {
  const qc = useQueryClient();
  const cid = campaignId || campaigns[0]?.id || '';
  const { data, isLoading, error } = useQuery<SeqData>({
    queryKey: ['prospecting-sequence', cid], queryFn: () => api.get(`/prospecting/campaigns/${cid}/sequence`).then(r => r.data), enabled: ready && !!cid, refetchInterval: 60_000,
  });
  const [seq, setSeq] = useState<Sequence | null>(null);
  const [dirty, setDirty] = useState(false);
  const [enroll, setEnroll] = useState<{ ids?: string[]; stage?: string } | null>(null);
  const [who, setWho] = useState('interesado');
  useEffect(() => { setSeq(null); setDirty(false); }, [cid]);
  useEffect(() => { if (data && !dirty) setSeq(data.sequence); }, [data, dirty]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['prospecting-sequence'] });
  const save = useMutation({ mutationFn: () => api.put(`/prospecting/campaigns/${cid}/sequence`, seq).then(r => r.data), onSuccess: () => { setDirty(false); refresh(); } });
  const pause = useMutation({ mutationFn: (paused: boolean) => api.post(`/prospecting/campaigns/${cid}/sequence/pause`, { paused }).then(r => r.data), onSuccess: refresh });
  const stop = useMutation({ mutationFn: (id: string) => api.post(`/prospecting/leads/${id}/sequence/stop`).then(r => r.data), onSuccess: refresh });

  if (!ready) return <div className="card p-5 text-sm text-amber-800 bg-amber-50 border border-amber-200 flex gap-2"><AlertTriangle size={16} className="flex-shrink-0 mt-0.5"/> Falta actualizar la base de datos para las secuencias (migración 042). Hasta entonces no se puede enviar nada.</div>;
  if (!campaigns.length) return <div className="card p-8 text-center text-sm text-gray-500">Primero crea una búsqueda en «Búsquedas»: la secuencia va unida a una búsqueda.</div>;

  const edit = (patch: Partial<Sequence>) => { setSeq(s => s ? { ...s, ...patch } : s); setDirty(true); };
  const editStep = (i: number, patch: Partial<Step>) => edit({ steps: (seq?.steps ?? []).map((s, j) => j === i ? { ...s, ...patch } : s) });
  const hasLinkBefore = (i: number) => (seq?.steps ?? []).slice(0, i).some(s => s.channel === 'email' && /\{\{\s*enlace\s*\}\}/i.test(s.body));
  const s = data?.summary;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className="input w-auto" value={cid} onChange={e => setCampaignId(e.target.value)} aria-label="Búsqueda">
          {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {data && data.sequence.steps.length > 0 && (
          <button type="button" className="btn-outline" disabled={pause.isPending} onClick={() => pause.mutate(!data.sequence.paused)}>
            {data.sequence.paused ? <><Play size={15}/> Reanudar los envíos</> : <><Pause size={15}/> Pausar los envíos</>}
          </button>
        )}
        {data?.sequence.paused && <span className="badge-pending">En pausa: no sale nada</span>}
      </div>
      {isLoading && <div className="card p-8 text-center text-gray-400"><Loader2 className="animate-spin mx-auto"/></div>}
      {error && <div className="card p-5 text-sm text-red-600">{errText(error)}</div>}

      {data && seq && (
        <>
          {!data.smtp && <div className="card p-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 flex gap-2"><AlertTriangle size={16} className="flex-shrink-0 mt-0.5"/> El correo saliente no está configurado (Configuración → Integraciones).</div>}

          {s && s.total > 0 && (
            <div className="card p-5">
              <h3 className="font-semibold text-gray-900">Cómo va</h3>
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                <div><p className="text-2xl font-bold text-gray-900">{s.total}</p><p className="text-gray-500">negocios ({s.active} en marcha)</p></div>
                <div><p className="text-2xl font-bold text-gray-900">{s.emails + s.whatsapps}</p><p className="text-gray-500">mensajes enviados</p></div>
                <div><p className="text-2xl font-bold text-gray-900">{s.clicked}</p><p className="text-gray-500">pulsaron el enlace</p></div>
                <div><p className="text-2xl font-bold" style={{ color: 'var(--primary)' }}>{s.replied}</p><p className="text-gray-500">respondieron</p></div>
              </div>
              <p className="text-xs text-gray-500 mt-3">Bajas: {s.unsubscribed} · fallos de envío: {s.errors} · aperturas: {s.opened_approx} (dato orientativo: muchos programas de correo abren los mensajes sin que nadie los lea).</p>
              {!data.in_window && s.active > 0 && <p className="text-xs text-gray-500 mt-1 flex gap-1.5"><Clock size={13} className="flex-shrink-0 mt-0.5"/> Ahora no se envía: los mensajes salen de lunes a viernes de 9 a 19 h.</p>}
            </div>
          )}

          <div className="card p-5 space-y-4">
            <div>
              <h3 className="font-semibold text-gray-900">Mensajes de la secuencia</h3>
              <p className="text-sm text-gray-500 mt-0.5">Se envían en orden. Si el negocio responde o se da de baja, se para sola y te llega un aviso. Guardar no envía nada.</p>
            </div>
            {seq.steps.map((st, i) => {
              const tpl = data.templates.find(t => t.name === st.template);
              return (
                <div key={i} className="rounded-xl border border-gray-200 p-4 space-y-3">
                  <div className="flex flex-wrap items-end gap-3">
                    <span className="text-sm font-semibold text-gray-900 mr-auto flex items-center gap-1.5">{st.channel === 'email' ? <Mail size={15}/> : <MessageCircle size={15}/>} Mensaje {i + 1}</span>
                    <div><label className="label">Canal</label>
                      <select className="input w-auto" value={st.channel} onChange={e => editStep(i, { channel: e.target.value as Step['channel'] })}>
                        <option value="email">Correo</option><option value="whatsapp">WhatsApp (plantilla)</option>
                      </select></div>
                    {i > 0 && <div><label className="label">Días después del anterior</label><input className="input w-24" type="number" min={1} max={60} value={st.wait_days} onChange={e => editStep(i, { wait_days: Number(e.target.value) })}/></div>}
                    {i > 0 && <div><label className="label">Cuándo se envía</label>
                      <select className="input w-auto" value={st.when} onChange={e => editStep(i, { when: e.target.value as When })}>
                        <option value="siempre">Siempre</option>
                        <option value="sin_clic" disabled={!hasLinkBefore(i)}>Solo si NO pulsó el enlace</option>
                        <option value="clic" disabled={!hasLinkBefore(i)}>Solo si pulsó el enlace</option>
                      </select></div>}
                    <button type="button" className="btn-ghost" aria-label={`Quitar el mensaje ${i + 1}`} onClick={() => edit({ steps: seq.steps.filter((_, j) => j !== i) })}><Trash2 size={16}/></button>
                  </div>
                  {st.channel === 'email' ? (
                    <>
                      <div><label className="label">Asunto</label><input className="input w-full" maxLength={150} value={st.subject} onChange={e => editStep(i, { subject: e.target.value })} placeholder="Una idea para {{negocio}}"/></div>
                      <div><label className="label">Texto</label><textarea className="input w-full" rows={7} maxLength={3000} value={st.body} onChange={e => editStep(i, { body: e.target.value })} placeholder={'Hola,\n\nHe visto {{negocio}} y…\n\n{{enlace}}'}/></div>
                    </>
                  ) : (
                    <>
                      <div><label className="label">Plantilla aprobada</label>
                        <select className="input w-full" value={st.template} onChange={e => { const t = data.templates.find(x => x.name === e.target.value); editStep(i, { template: e.target.value, params: Array(t?.params ?? 0).fill('') }); }}>
                          <option value="">Elige una plantilla</option>
                          {data.templates.map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
                        </select>
                        {data.templates_error && <p className="text-xs text-amber-700 mt-1">{data.templates_error}</p>}
                      </div>
                      {tpl && <p className="text-sm text-gray-600 whitespace-pre-wrap rounded-lg bg-gray-50 p-3">{tpl.text}</p>}
                      {st.params.map((p, k) => (
                        <div key={k}><label className="label">Variable {k + 1}</label><input className="input w-full" value={p} onChange={e => editStep(i, { params: st.params.map((x, y) => y === k ? e.target.value : x) })} placeholder="{{negocio}}"/></div>
                      ))}
                      <p className="text-xs text-gray-500 flex gap-1.5"><Info size={13} className="flex-shrink-0 mt-0.5"/> Solo sale a los negocios que tengan apuntado que dieron permiso para WhatsApp. A los demás se les salta este mensaje.</p>
                    </>
                  )}
                </div>
              );
            })}
            {seq.steps.length < 6 && <button type="button" className="btn-outline" onClick={() => edit({ steps: [...seq.steps, newStep(seq.steps.length === 0)] })}><Plus size={15}/> Añadir mensaje</button>}
            <p className="text-xs text-gray-500">Puedes escribir <code>{'{{negocio}}'}</code>, <code>{'{{ciudad}}'}</code>, <code>{'{{tipo}}'}</code>, <code>{'{{frase}}'}</code> (la frase a medida de cada negocio) y <code>{'{{enlace}}'}</code>. La firma con tu foto y la línea para darse de baja se añaden solas.</p>
            <div className="grid sm:grid-cols-[1fr_auto_auto] gap-3">
              <div><label className="label">Página a la que lleva {'{{enlace}}'}</label><input className="input w-full" value={seq.link} onChange={e => edit({ link: e.target.value })} placeholder="https://…"/></div>
              <div><label className="label">Texto del enlace</label><input className="input w-full" maxLength={60} value={seq.link_text} onChange={e => edit({ link_text: e.target.value })}/></div>
              <div><label className="label">Envíos al día</label><input className="input w-24" type="number" min={1} max={50} value={seq.daily_limit} onChange={e => edit({ daily_limit: Number(e.target.value) })}/></div>
            </div>
            {save.isError && <p className="text-sm text-red-600">{errText(save.error)}</p>}
            <div className="flex items-center justify-end gap-3">
              {save.isSuccess && !dirty && <span className="text-sm text-emerald-700"><CheckCircle2 size={14} className="inline -mt-0.5"/> Guardada</span>}
              <button type="button" className="btn-primary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{save.isPending ? <Loader2 size={15} className="animate-spin"/> : null} Guardar la secuencia</button>
            </div>
          </div>

          {data.sequence.steps.length > 0 && (
            <div className="card p-5">
              <h3 className="font-semibold text-gray-900">Meter negocios</h3>
              <p className="text-sm text-gray-500 mt-0.5">En esta búsqueda hay {data.candidates.total} negocios: {data.candidates.with_email} con correo y {data.candidates.wa_consent} con permiso de WhatsApp. También puedes meterlos uno a uno desde su ficha.</p>
              <div className="flex flex-wrap items-end gap-2 mt-3">
                <div><label className="label">Cuáles</label>
                  <select className="input w-auto" value={who} onChange={e => setWho(e.target.value)}>
                    <option value="interesado">Los que están «Interesado»</option>
                    <option value="volver">Los de «Volver otro día»</option>
                    <option value="nuevo">Los de «Por visitar» (sin contacto previo)</option>
                  </select></div>
                <button type="button" className="btn-primary" disabled={dirty} onClick={() => setEnroll({ stage: who })}><Send size={15}/> Ver a quién iría</button>
                {dirty && <span className="text-xs text-gray-500">Guarda antes los cambios.</span>}
              </div>
            </div>
          )}

          {data.people.length > 0 && (
            <div className="card p-5 overflow-x-auto">
              <h3 className="font-semibold text-gray-900 mb-3">Negocio a negocio</h3>
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-gray-400 uppercase tracking-wide"><th className="pb-2 pr-3">Negocio</th><th className="pb-2 pr-3">Estado</th><th className="pb-2 pr-3">Enviados</th><th className="pb-2 pr-3">Qué ha hecho</th><th className="pb-2"></th></tr></thead>
                <tbody>
                  {data.people.map(p => (
                    <tr key={p.id} className="border-t border-gray-100 align-top">
                      <td className="py-2 pr-3 font-medium text-gray-900">{p.name}<span className="block text-xs font-normal text-gray-400">{p.city}</span></td>
                      <td className="py-2 pr-3">
                        {p.state === 'activo' ? <span className="badge-pending">En marcha</span> : p.state === 'terminado' ? <span className="badge-draft">Terminada</span> : <span className={p.stopped_reason === 'respuesta' ? 'badge-paid' : 'badge-cancelled'}>{STOP[p.stopped_reason] ?? 'Parada'}</span>}
                        {p.next_at && <span className="block text-xs text-gray-400 mt-1">Siguiente: {fmtWhen(p.next_at)}</span>}
                        {p.error && <span className="block text-xs text-red-600 mt-1">{p.error}</span>}
                      </td>
                      <td className="py-2 pr-3 text-gray-700">{p.sent}{p.last_sent_at ? <span className="block text-xs text-gray-400">{fmtWhen(p.last_sent_at)}</span> : null}{p.skipped.length ? <span className="block text-xs text-gray-400" title={p.skipped.join(' · ')}>{p.skipped.length} saltado{p.skipped.length === 1 ? '' : 's'}</span> : null}</td>
                      <td className="py-2 pr-3 text-gray-700 space-y-0.5">
                        {p.replied_at && <p style={{ color: 'var(--primary)' }} className="font-medium"><Reply size={13} className="inline -mt-0.5"/> Respondió por {p.replied_via === 'whatsapp' ? 'WhatsApp' : 'correo'} · {fmtWhen(p.replied_at)}</p>}
                        {p.clicked_at && <p><MousePointerClick size={13} className="inline -mt-0.5 text-gray-400"/> Pulsó el enlace · {fmtWhen(p.clicked_at)}</p>}
                        {!p.replied_at && !p.clicked_at && <p className="text-gray-400">{p.opened_approx ? 'Puede que lo haya abierto' : 'Nada todavía'}</p>}
                      </td>
                      <td className="py-2 text-right">{p.state === 'activo' && <button type="button" className="btn-ghost text-xs" disabled={stop.isPending} onClick={() => stop.mutate(p.id)}><Ban size={13}/> Parar</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {enroll && <EnrollModal campaignId={cid} body={enroll} onClose={() => setEnroll(null)}/>}
    </div>
  );
}
