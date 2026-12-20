import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import {
  Radar, Loader2, Lock, Plus, Play, Trash2, X, MapPin, Phone, Globe, Mail, MessageCircle, Star, Clock, Route,
  CalendarPlus, ThumbsDown, ThumbsUp, RotateCcw, AlertTriangle, CheckCircle2, Info, Search, ExternalLink, KeyRound, Send, Ban, ListOrdered, Sparkles, LineChart,
} from 'lucide-react';
import SequenceTab, { ChooseSequence, SeqNav, type PendingLead } from './SequenceTab';
import AssistantTab from './AssistantTab';
import { SearchFunnelCard, useFunnel } from './FunnelView';

interface Requirements { cita_previa?: boolean; whatsapp?: '' | 'confirmado' | 'probable'; web?: boolean; sin_web?: boolean; telefono?: boolean; email?: boolean; min_resenas?: number; excluir_cadenas?: boolean }
interface Template { key: string; label: string; product: string; sectors: string[]; requirements: Requirements; signals: string }
interface Access { ok: boolean; enabled: boolean; ready: boolean; apify: boolean; ai: boolean; systeme: boolean; sequences?: boolean; templates: Template[] }
interface Campaign {
  id: string; name: string; product: string; sectors: string[]; zone: string; max_leads: number; requirements: Requirements;
  min_score: number; max_cost_usd: number; cost_usd: number; status: 'borrador' | 'buscando' | 'lista' | 'error'; step: string; error: string | null;
  stats: { found?: number; repeated?: number; already?: number; saved?: number; ai_scored?: number; without_email?: number; discards?: { reason: string; n: number }[] };
  created_at: string; finished_at: string | null; leads_by_stage: Record<string, number>;
}
interface Evidence { signal: string; text: string; source: string; url?: string }
interface Lead {
  id: string; campaign_id: string | null; name: string; category: string; address: string; city: string; postal_code: string;
  phone_e164: string; phone_kind: string; emails: string[]; website: string; domain: string; rating: number | null; reviews_count: number;
  opening_hours: { day: string; hours: string }[]; maps_url: string; whatsapp_status: 'confirmado' | 'probable' | 'no_detectado'; chain: boolean;
  score: number; reasons: string[]; evidence: Evidence[]; angle: string; script: string; stage: string; next_date: string | null;
  appointment: { kind: string; date: string; time: string; meet_link: string | null } | null; history: { at: string; type: string; note: string }[];
  hours_today?: string | null;
  seq_state?: 'activo' | 'terminado' | 'parado' | null; wa_consent_at?: string | null;
  seq?: { sent?: { at: string }[]; clicked_at?: string | null; replied_at?: string | null; replied_via?: string | null; stopped_reason?: string } | null;
}

const STAGE: Record<string, { label: string; cls: string }> = {
  nuevo: { label: 'Por visitar', cls: 'badge-draft' },
  volver: { label: 'Volver otro día', cls: 'badge-pending' },
  interesado: { label: 'Interesado', cls: 'badge-paid' },
  cita: { label: 'Cita concertada', cls: 'badge-paid' },
  no_interesado: { label: 'No le interesa', cls: 'badge-overdue' },
  descartado: { label: 'Descartado', cls: 'badge-cancelled' },
};
const WA: Record<string, string> = { confirmado: 'WhatsApp visto', probable: 'WhatsApp probable (móvil)', no_detectado: 'Sin WhatsApp a la vista' };
const errText = (e: any) => String(e?.response?.data?.message ?? e?.message ?? 'No se ha podido hacer.');
const fmtDate = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
const fmtPhone = (p: string) => p.replace(/^\+34(\d{3})(\d{2})(\d{2})(\d{2})$/, '$1 $2 $3 $4');
const usd = (n: number) => `${Number(n || 0).toFixed(2).replace('.', ',')} USD`;

function Modal({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: React.ReactNode }) {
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

/* ── Clave de Apify ─────────────────────────────────────────── */
function ApifyKey({ configured }: { configured: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(!configured);
  const [token, setToken] = useState('');
  const save = useMutation({
    mutationFn: () => api.post('/prospecting/apify-token', { token }).then(r => r.data),
    onSuccess: () => { setToken(''); setOpen(false); qc.invalidateQueries({ queryKey: ['prospecting-access'] }); },
  });
  if (!open) return (
    <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(true)}><KeyRound size={14}/> Cambiar la clave de Apify</button>
  );
  return (
    <div className="card p-5">
      <h3 className="font-semibold text-gray-900 flex items-center gap-2"><KeyRound size={16}/> Clave de Apify</h3>
      <p className="text-sm text-gray-500 mt-1">Apify es el servicio que busca los negocios en Google Maps. La clave está en Apify → Settings → API &amp; Integrations. Se comprueba antes de guardarla.</p>
      <div className="flex flex-wrap gap-2 mt-3">
        <input className="input flex-1 min-w-[220px]" type="password" autoComplete="off" placeholder="apify_api_…" value={token} onChange={e => setToken(e.target.value)}/>
        <button type="button" className="btn-primary" disabled={token.trim().length < 20 || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? <Loader2 size={15} className="animate-spin"/> : null} Guardar y comprobar
        </button>
        {configured && <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancelar</button>}
      </div>
      {save.isError && <p className="text-sm text-red-600 mt-2">{errText(save.error)}</p>}
    </div>
  );
}

/* ── Campaña nueva ──────────────────────────────────────────── */
function CampaignForm({ templates, onClose }: { templates: Template[]; onClose: () => void }) {
  const qc = useQueryClient();
  const first = templates[0];
  const [tpl, setTpl] = useState(first?.key ?? '');
  const [f, setF] = useState({
    product: first?.product ?? '', sectors: (first?.sectors ?? []).join(', '), zone: '', max_leads: 30, signals: first?.signals ?? '',
    exclusions: '', success_case: '', min_score: 60, max_cost_usd: 3, requirements: { ...(first?.requirements ?? {}) } as Requirements,
  });
  const pick = (key: string) => {
    setTpl(key);
    const t = templates.find(x => x.key === key);
    if (t) setF(v => ({ ...v, product: t.product, sectors: t.sectors.join(', '), signals: t.signals, requirements: { ...t.requirements } }));
  };
  const req = (k: keyof Requirements, v: any) => setF(x => ({ ...x, requirements: { ...x.requirements, [k]: v } }));
  const create = useMutation({
    mutationFn: () => api.post('/prospecting/campaigns', f).then(r => r.data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['prospecting-campaigns'] }); onClose(); },
  });
  const Check = ({ k, label }: { k: keyof Requirements; label: string }) => (
    <label className="flex items-center gap-2 text-sm text-gray-700">
      <input type="checkbox" checked={!!f.requirements[k]} onChange={e => req(k, e.target.checked)}/> {label}
    </label>
  );
  return (
    <Modal title="Nueva búsqueda de negocios" onClose={onClose} wide>
      <div className="space-y-4">
        <div>
          <label className="label">Qué quieres ofrecer</label>
          <select className="input w-full" value={tpl} onChange={e => pick(e.target.value)}>
            {templates.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
            <option value="">Otra cosa (lo escribo yo)</option>
          </select>
          <textarea className="input w-full mt-2" rows={2} value={f.product} onChange={e => setF({ ...f, product: e.target.value })} placeholder="Qué hace el producto, en una frase"/>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="label">Tipos de negocio (separados por comas)</label>
            <input className="input w-full" value={f.sectors} onChange={e => setF({ ...f, sectors: e.target.value })} placeholder="peluquería, centro de estética"/>
          </div>
          <div>
            <label className="label">Zona</label>
            <input className="input w-full" value={f.zone} onChange={e => setF({ ...f, zone: e.target.value })} placeholder="Benalmádena, Málaga"/>
          </div>
        </div>
        <div>
          <label className="label">Qué tiene que cumplir para encajar</label>
          <div className="grid sm:grid-cols-2 gap-2">
            <Check k="cita_previa" label="Trabaja con cita previa"/>
            <Check k="telefono" label="Publica un teléfono"/>
            <Check k="web" label="Tiene web propia"/>
            <Check k="sin_web" label="No tiene web propia"/>
            <Check k="email" label="Tiene un correo publicado"/>
            <Check k="excluir_cadenas" label="No es cadena ni franquicia"/>
          </div>
          <div className="grid sm:grid-cols-2 gap-4 mt-3">
            <div>
              <label className="label">WhatsApp</label>
              <select className="input w-full" value={f.requirements.whatsapp ?? ''} onChange={e => req('whatsapp', e.target.value)}>
                <option value="">No hace falta</option>
                <option value="probable">Visto, o al menos un móvil publicado</option>
                <option value="confirmado">Visto en su web o en Google Maps</option>
              </select>
            </div>
            <div>
              <label className="label">Mínimo de reseñas en Google</label>
              <input className="input w-full" type="number" min={0} value={f.requirements.min_resenas ?? ''} onChange={e => req('min_resenas', Number(e.target.value) || undefined)} placeholder="Sin mínimo"/>
            </div>
          </div>
        </div>
        <div>
          <label className="label">Qué suma puntos (no es obligatorio)</label>
          <textarea className="input w-full" rows={2} value={f.signals} onChange={e => setF({ ...f, signals: e.target.value })}/>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="label">Qué lo descarta</label>
            <input className="input w-full" value={f.exclusions} onChange={e => setF({ ...f, exclusions: e.target.value })} placeholder="p. ej. centros dentro de un hotel"/>
          </div>
          <div>
            <label className="label">Caso real que se puede citar (opcional)</label>
            <input className="input w-full" value={f.success_case} onChange={e => setF({ ...f, success_case: e.target.value })} placeholder="Solo si es verdad y se puede contar"/>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-4">
          <div>
            <label className="label">Negocios como máximo</label>
            <input className="input w-full" type="number" min={5} max={100} value={f.max_leads} onChange={e => setF({ ...f, max_leads: Number(e.target.value) })}/>
          </div>
          <div>
            <label className="label">Puntuación mínima</label>
            <input className="input w-full" type="number" min={0} max={100} value={f.min_score} onChange={e => setF({ ...f, min_score: Number(e.target.value) })}/>
          </div>
          <div>
            <label className="label">Tope de gasto (USD)</label>
            <input className="input w-full" type="number" min={0.5} max={20} step={0.5} value={f.max_cost_usd} onChange={e => setF({ ...f, max_cost_usd: Number(e.target.value) })}/>
          </div>
        </div>
        <p className="text-xs text-gray-500 flex gap-1.5"><Info size={14} className="flex-shrink-0 mt-0.5"/> Guardar no busca nada ni gasta: la búsqueda empieza cuando pulses «Buscar». Apify corta la búsqueda si llega al tope de gasto.</p>
        {create.isError && <p className="text-sm text-red-600">{errText(create.error)}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="button" className="btn-primary" disabled={create.isPending || !f.zone.trim() || !f.sectors.trim()} onClick={() => create.mutate()}>Guardar búsqueda</button>
        </div>
      </div>
    </Modal>
  );
}

/* ── Campañas ───────────────────────────────────────────────── */
function Campaigns({ access, onSee, onAssist }: { access: Access; onSee: (id: string) => void; onAssist: (c: { id: string; name: string; mode?: 'review' }) => void }) {
  const qc = useQueryClient();
  const funnel = useFunnel();
  const [form, setForm] = useState(false);
  const [confirm, setConfirm] = useState<Campaign | null>(null);
  const [remove, setRemove] = useState<Campaign | null>(null);
  const { data, isLoading } = useQuery<Campaign[]>({
    queryKey: ['prospecting-campaigns'], queryFn: () => api.get('/prospecting/campaigns').then(r => r.data),
    refetchInterval: q => ((q.state.data as Campaign[] | undefined)?.some(c => c.status === 'buscando') ? 4000 : false),
  });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['prospecting-campaigns'] }); qc.invalidateQueries({ queryKey: ['prospecting-leads'] }); qc.invalidateQueries({ queryKey: ['prospecting-route'] }); qc.invalidateQueries({ queryKey: ['prospecting-funnel'] }); };
  const run = useMutation({ mutationFn: (id: string) => api.post(`/prospecting/campaigns/${id}/run`).then(r => r.data), onSuccess: () => { setConfirm(null); refresh(); } });
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/prospecting/campaigns/${id}`).then(r => r.data), onSuccess: () => { setRemove(null); refresh(); } });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ApifyKey configured={access.apify}/>
        <button type="button" className="btn-primary" onClick={() => setForm(true)}><Plus size={16}/> Nueva búsqueda</button>
      </div>
      {!access.ai && <div className="card p-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 flex gap-2"><AlertTriangle size={16} className="flex-shrink-0 mt-0.5"/> Sin la clave de Claude o de OpenAI la búsqueda funciona, pero no se redacta el guion de cada negocio.</div>}
      {isLoading && <div className="card p-8 text-center text-gray-400"><Loader2 className="animate-spin mx-auto"/></div>}
      {!isLoading && !data?.length && <div className="card p-8 text-center text-sm text-gray-500">Todavía no hay ninguna búsqueda. Crea la primera con «Nueva búsqueda».</div>}
      {(data ?? []).map(c => {
        const total = Object.values(c.leads_by_stage).reduce((a, b) => a + b, 0);
        const res = funnel.data?.searches.find(s => s.id === c.id);
        return (
          <div key={c.id} className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-semibold text-gray-900">{c.name}</h3>
                <p className="text-sm text-gray-500 mt-0.5">{c.sectors.join(', ')} · {c.zone} · hasta {c.max_leads} negocios · tope {usd(c.max_cost_usd)}</p>
              </div>
              <div className="flex items-center gap-2">
                {c.status === 'buscando'
                  ? <span className="badge-pending"><Loader2 size={12} className="animate-spin mr-1"/> {c.step || 'Buscando'}</span>
                  : <button type="button" className="btn-outline" disabled={!access.apify} onClick={() => setConfirm(c)}><Play size={15}/> {c.status === 'borrador' ? 'Buscar' : 'Buscar más'}</button>}
                {c.status !== 'buscando' && <button type="button" className="btn-ghost" aria-label="Borrar búsqueda" onClick={() => setRemove(c)}><Trash2 size={16}/></button>}
              </div>
            </div>
            {c.status === 'error' && <p className="text-sm text-red-600 mt-3 flex gap-1.5"><AlertTriangle size={15} className="flex-shrink-0 mt-0.5"/> {c.error}</p>}
            {c.status === 'lista' && (
              <div className="mt-4 text-sm text-gray-700 space-y-2">
                <p><CheckCircle2 size={15} className="inline text-emerald-600 -mt-0.5"/> Encontrados en Google Maps: <b>{c.stats.found ?? 0}</b> · guardados porque encajan: <b>{c.stats.saved ?? 0}</b> · sin correo (solo visita o llamada): <b>{c.stats.without_email ?? 0}</b> · gastado: <b>{usd(c.cost_usd)}</b></p>
                {!!c.stats.discards?.length && (
                  <details className="text-gray-600">
                    <summary className="cursor-pointer text-gray-500">Por qué se han quedado fuera los demás</summary>
                    <ul className="mt-2 space-y-0.5 pl-4 list-disc">
                      {(c.stats.repeated || c.stats.already) ? <li>Repetidos o ya guardados de otra búsqueda: {(c.stats.repeated ?? 0) + (c.stats.already ?? 0)}</li> : null}
                      {c.stats.discards.map(d => <li key={d.reason}>{d.reason}: {d.n}</li>)}
                    </ul>
                  </details>
                )}
              </div>
            )}
            {total > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {Object.entries(c.leads_by_stage).map(([s, n]) => <span key={s} className={STAGE[s]?.cls ?? 'badge-draft'}>{STAGE[s]?.label ?? s}: {n}</span>)}
                <button type="button" className="btn-ghost text-xs" onClick={() => onSee(c.id)}>Ver sus negocios</button>
                {access.sequences && access.ai && c.status === 'lista' && <button type="button" className="btn-outline text-xs" onClick={() => onAssist({ id: c.id, name: c.name })}><Sparkles size={13}/> Crear campaña con el asistente</button>}
                {access.sequences && access.ai && !!res?.funnel.in_campaign && <button type="button" className="btn-outline text-xs" onClick={() => onAssist({ id: c.id, name: c.name, mode: 'review' })}><LineChart size={13}/> Revisar resultados con el asistente</button>}
              </div>
            )}
            {res && funnel.data && res.funnel.businesses > 0 && <SearchFunnelCard s={res} detailed={funnel.data.detailed} min={funnel.data.min_sample}/>}
          </div>
        );
      })}
      {form && <CampaignForm templates={access.templates} onClose={() => setForm(false)}/>}
      {confirm && (
        <Modal title="Lanzar la búsqueda" onClose={() => setConfirm(null)}>
          <p className="text-sm text-gray-700">Se va a buscar <b>{confirm.sectors.join(', ')}</b> en <b>{confirm.zone}</b>. Tarda unos minutos y Apify cobrará como máximo <b>{usd(confirm.max_cost_usd)}</b>. Buscar no envía nada a ningún negocio.</p>
          {run.isError && <p className="text-sm text-red-600 mt-3">{errText(run.error)}</p>}
          <div className="flex justify-end gap-2 mt-5">
            <button type="button" className="btn-ghost" onClick={() => setConfirm(null)}>Cancelar</button>
            <button type="button" className="btn-primary" disabled={run.isPending} onClick={() => run.mutate(confirm.id)}>Buscar ahora</button>
          </div>
        </Modal>
      )}
      {remove && (
        <Modal title="Borrar la búsqueda" onClose={() => setRemove(null)}>
          <p className="text-sm text-gray-700">Se borra «{remove.name}» y sus negocios que siguen «Por visitar». Los que ya tienen una gestión apuntada (cita, interesado, no le interesa…) se conservan.</p>
          {del.isError && <p className="text-sm text-red-600 mt-3">{errText(del.error)}</p>}
          <div className="flex justify-end gap-2 mt-5">
            <button type="button" className="btn-ghost" onClick={() => setRemove(null)}>Cancelar</button>
            <button type="button" className="btn-primary" disabled={del.isPending} onClick={() => del.mutate(remove.id)}>Borrar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ── Ficha de un negocio y resultado de la visita ───────────── */
function LeadCard({ lead, access, compact }: { lead: Lead; access: Access; compact?: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<'' | 'volver' | 'cita' | 'no'>('');
  const [note, setNote] = useState('');
  const [next, setNext] = useState('');
  const [appt, setAppt] = useState({ kind: 'visita', date: '', time: '', person: '', email: lead.emails[0] ?? '' });
  const [result, setResult] = useState<any>(null);
  const [enroll, setEnroll] = useState(false);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['prospecting-leads'] }); qc.invalidateQueries({ queryKey: ['prospecting-route'] }); qc.invalidateQueries({ queryKey: ['prospecting-campaigns'] }); };
  const update = useMutation({
    mutationFn: (body: any) => api.put(`/prospecting/leads/${lead.id}`, body).then(r => r.data),
    onSuccess: () => { setPanel(''); setNote(''); refresh(); },
  });
  const book = useMutation({
    mutationFn: () => api.post(`/prospecting/leads/${lead.id}/appointment`, { ...appt, note }).then(r => r.data),
    onSuccess: r => { setResult(r); setPanel(''); setNote(''); refresh(); },
  });
  const seqAct = useMutation({
    mutationFn: (a: { path: string; body?: any }) => api.post(`/prospecting/leads/${lead.id}/${a.path}`, a.body ?? {}).then(r => r.data),
    onSuccess: () => { refresh(); qc.invalidateQueries({ queryKey: ['prospecting-sequence'] }); },
  });
  const st = STAGE[lead.stage] ?? STAGE.nuevo;
  const sq = lead.seq ?? {};
  const seqText = !lead.seq_state ? '' : sq.replied_at ? `Ha respondido por ${sq.replied_via === 'whatsapp' ? 'WhatsApp' : 'correo'}`
    : lead.seq_state === 'activo' ? `En una campaña de correo · ${(sq.sent ?? []).length} enviados${sq.clicked_at ? ' · pulsó el enlace' : ''}`
    : sq.stopped_reason === 'baja' ? 'Se dio de baja de los correos'
    : `Campaña de correo ${lead.seq_state === 'terminado' ? 'terminada' : 'parada'} · ${(sq.sent ?? []).length} enviados${sq.clicked_at ? ' · pulsó el enlace' : ''}`;
  const closed = ['cita', 'no_interesado', 'descartado'].includes(lead.stage);
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-gray-900">{lead.name} {lead.chain && <span className="badge-pending ml-1">Posible cadena</span>}</p>
          <p className="text-xs text-gray-500">{lead.category}{lead.rating != null ? <> · <Star size={11} className="inline -mt-0.5"/> {String(lead.rating).replace('.', ',')} ({lead.reviews_count})</> : null}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={st.cls}>{st.label}{lead.stage === 'volver' && lead.next_date ? ` · ${fmtDate(lead.next_date)}` : ''}</span>
          <span className="text-sm font-bold" style={{ color: 'var(--primary)' }} title="Puntuación de 0 a 100">{lead.score}</span>
        </div>
      </div>
      <div className="mt-2 text-sm text-gray-700 space-y-1">
        {lead.address && <p><MapPin size={14} className="inline -mt-0.5 text-gray-400"/> {lead.address} {lead.maps_url && <a className="underline text-xs ml-1" style={{ color: 'var(--primary)' }} href={lead.maps_url} target="_blank" rel="noopener noreferrer">Abrir en Maps <ExternalLink size={10} className="inline"/></a>}</p>}
        {lead.hours_today !== undefined && <p><Clock size={14} className="inline -mt-0.5 text-gray-400"/> Hoy: {lead.hours_today ?? 'horario no publicado'}</p>}
        <p className="flex flex-wrap gap-x-4 gap-y-1">
          {lead.phone_e164 && <a href={`tel:${lead.phone_e164}`} className="underline"><Phone size={14} className="inline -mt-0.5 text-gray-400"/> {fmtPhone(lead.phone_e164)}</a>}
          <span><MessageCircle size={14} className="inline -mt-0.5 text-gray-400"/> {WA[lead.whatsapp_status]}</span>
          {lead.emails[0] && <span><Mail size={14} className="inline -mt-0.5 text-gray-400"/> {lead.emails[0]}</span>}
          {lead.website && /^https?:\/\//.test(lead.website) && <a href={lead.website} target="_blank" rel="noopener noreferrer" className="underline"><Globe size={14} className="inline -mt-0.5 text-gray-400"/> {lead.domain || 'web'}</a>}
        </p>
      </div>
      {seqText && <p className="mt-2 text-sm font-medium" style={{ color: sq.replied_at ? 'var(--primary)' : undefined }}><Send size={13} className="inline -mt-0.5 mr-1"/>{seqText}</p>}
      {lead.script && <p className="mt-3 text-sm text-gray-800 rounded-lg p-3" style={{ background: 'color-mix(in srgb, var(--primary) 7%, transparent)' }}><b>Qué decir al entrar:</b> {lead.script}</p>}
      {!compact || open ? (
        <div className="mt-3 text-sm">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Por qué encaja</p>
          <ul className="mt-1 space-y-0.5 pl-4 list-disc text-gray-700">{lead.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
          {open && (
            <>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mt-3">De dónde sale cada dato</p>
              <ul className="mt-1 space-y-0.5 pl-4 list-disc text-gray-600">
                {lead.evidence.map((e, i) => <li key={i}>{e.text} <span className="text-gray-400">({e.source === 'web' ? 'su web' : e.source === 'resenas' ? 'reseñas de Google' : 'Google Maps'})</span></li>)}
              </ul>
              {lead.history.length > 1 && (
                <>
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mt-3">Lo apuntado</p>
                  <ul className="mt-1 space-y-0.5 pl-4 list-disc text-gray-600">{lead.history.slice(1).map((h, i) => <li key={i}>{fmtDate(h.at)} · {STAGE[h.type]?.label ?? h.type}{h.note ? `: ${h.note}` : ''}</li>)}</ul>
                </>
              )}
            </>
          )}
        </div>
      ) : null}
      {lead.appointment && <p className="mt-3 text-sm text-emerald-700"><CalendarPlus size={14} className="inline -mt-0.5"/> {lead.appointment.kind === 'visita' ? 'Visita' : 'Videollamada'} el {fmtDate(lead.appointment.date)} a las {lead.appointment.time}</p>}
      {result && (
        <div className="mt-3 text-sm rounded-lg p-3 bg-gray-50 space-y-1">
          <p>{result.calendar?.ok ? <><CheckCircle2 size={14} className="inline text-emerald-600 -mt-0.5"/> Apuntada en Google Calendar.</> : <><AlertTriangle size={14} className="inline text-amber-600 -mt-0.5"/> {result.calendar?.error}</>}</p>
          <p>{result.systeme?.ok ? <><CheckCircle2 size={14} className="inline text-emerald-600 -mt-0.5"/> Contacto creado en Systeme.io.</> : <><AlertTriangle size={14} className="inline text-amber-600 -mt-0.5"/> Systeme.io: {result.systeme?.error ?? 'no se ha creado el contacto'}</>}</p>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn-outline text-xs" onClick={() => setPanel(panel === 'cita' ? '' : 'cita')}><CalendarPlus size={14}/> Cita concertada</button>
        {lead.stage !== 'interesado' && lead.stage !== 'cita' && <button type="button" className="btn-ghost text-xs" disabled={update.isPending} onClick={() => update.mutate({ stage: 'interesado' })}><ThumbsUp size={14}/> Interesado</button>}
        <button type="button" className="btn-ghost text-xs" onClick={() => setPanel(panel === 'volver' ? '' : 'volver')}><RotateCcw size={14}/> Volver otro día</button>
        {lead.stage !== 'no_interesado' && <button type="button" className="btn-ghost text-xs" onClick={() => setPanel(panel === 'no' ? '' : 'no')}><ThumbsDown size={14}/> No le interesa</button>}
        {access.sequences && lead.seq_state !== 'activo' && !closed && <button type="button" className="btn-ghost text-xs" onClick={() => setEnroll(true)}><Send size={14}/> Meter en una campaña de correo</button>}
        {lead.seq_state === 'activo' && <button type="button" className="btn-ghost text-xs" disabled={seqAct.isPending} onClick={() => seqAct.mutate({ path: 'sequence/stop' })}><Ban size={14}/> Parar los mensajes</button>}
        {access.sequences && lead.phone_kind === 'movil' && !closed && (
          <button type="button" className="btn-ghost text-xs" disabled={seqAct.isPending} title="Márcalo solo si el negocio te ha dicho que le puedes escribir por WhatsApp" onClick={() => seqAct.mutate({ path: 'wa-consent', body: { on: !lead.wa_consent_at } })}>
            <MessageCircle size={14}/> {lead.wa_consent_at ? 'Con permiso de WhatsApp (quitar)' : 'Me dio permiso para WhatsApp'}
          </button>
        )}
        <button type="button" className="btn-ghost text-xs ml-auto" onClick={() => setOpen(!open)}>{open ? 'Menos' : 'Ver todo'}</button>
      </div>
      {enroll && <ChooseSequence lead={{ id: lead.id, name: lead.name }} onClose={() => setEnroll(false)}/>}

      {panel === 'volver' && (
        <div className="mt-3 grid sm:grid-cols-[auto_1fr_auto] gap-2 items-end">
          <div><label className="label">Cuándo</label><input className="input" type="date" value={next} onChange={e => setNext(e.target.value)}/></div>
          <div><label className="label">Nota</label><input className="input w-full" value={note} onChange={e => setNote(e.target.value)} placeholder="p. ej. el dueño está por las tardes"/></div>
          <button type="button" className="btn-primary" disabled={update.isPending} onClick={() => update.mutate({ stage: 'volver', next_date: next || null, note })}>Guardar</button>
        </div>
      )}
      {panel === 'no' && (
        <div className="mt-3 grid sm:grid-cols-[1fr_auto] gap-2 items-end">
          <div><label className="label">Motivo (opcional)</label><input className="input w-full" value={note} onChange={e => setNote(e.target.value)}/></div>
          <button type="button" className="btn-primary" disabled={update.isPending} onClick={() => update.mutate({ stage: 'no_interesado', note })}>Apuntar y no volver a buscarlo</button>
        </div>
      )}
      {panel === 'cita' && (
        <div className="mt-3 space-y-3">
          <div className="grid sm:grid-cols-3 gap-2">
            <div><label className="label">Tipo</label><select className="input w-full" value={appt.kind} onChange={e => setAppt({ ...appt, kind: e.target.value })}><option value="visita">Visita en su negocio</option><option value="videollamada">Videollamada</option></select></div>
            <div><label className="label">Día</label><input className="input w-full" type="date" value={appt.date} onChange={e => setAppt({ ...appt, date: e.target.value })}/></div>
            <div><label className="label">Hora</label><input className="input w-full" type="time" value={appt.time} onChange={e => setAppt({ ...appt, time: e.target.value })}/></div>
          </div>
          <div className="grid sm:grid-cols-2 gap-2">
            <div><label className="label">Con quién</label><input className="input w-full" value={appt.person} onChange={e => setAppt({ ...appt, person: e.target.value })} placeholder="Nombre del dueño o responsable"/></div>
            <div><label className="label">Su correo</label><input className="input w-full" type="email" value={appt.email} onChange={e => setAppt({ ...appt, email: e.target.value })} placeholder="Para crearlo en Systeme.io"/></div>
          </div>
          <div><label className="label">Nota</label><input className="input w-full" value={note} onChange={e => setNote(e.target.value)}/></div>
          <p className="text-xs text-gray-500">Se apunta en Google Calendar{access.systeme ? ' y, si hay correo, se crea el contacto en Systeme.io con las etiquetas «prospeccion» y «cita-visita» o «cita-videollamada»' : ' (Systeme.io no está conectado: no se crea el contacto)'}. Al negocio no se le envía nada.</p>
          <div className="flex justify-end"><button type="button" className="btn-primary" disabled={book.isPending || !appt.date || !appt.time} onClick={() => book.mutate()}>{book.isPending ? <Loader2 size={15} className="animate-spin"/> : null} Guardar la cita</button></div>
        </div>
      )}
      {(update.isError || book.isError || seqAct.isError) && <p className="text-sm text-red-600 mt-2">{errText(update.error ?? book.error ?? seqAct.error)}</p>}
    </div>
  );
}

/* ── Hoja de ruta ───────────────────────────────────────────── */
function RouteView({ access }: { access: Access }) {
  const { data, isLoading } = useQuery<{ date: string; total: number; later: number; groups: { zone: string; leads: Lead[] }[] }>({
    queryKey: ['prospecting-route'], queryFn: () => api.get('/prospecting/route').then(r => r.data),
  });
  if (isLoading) return <div className="card p-8 text-center text-gray-400"><Loader2 className="animate-spin mx-auto"/></div>;
  if (!data?.total) return <div className="card p-8 text-center text-sm text-gray-500">No hay negocios por visitar. Lanza una búsqueda en «Búsquedas».{data?.later ? ` Apuntados para volver más adelante: ${data.later}.` : ''}</div>;
  return (
    <div className="space-y-6">
      <p className="text-sm text-gray-500">{data.total} negocios por visitar, agrupados por zona y ordenados de norte a sur.{data.later ? ` Apuntados para volver más adelante: ${data.later}.` : ''}</p>
      {data.groups.map(g => (
        <section key={g.zone}>
          <h2 className="font-semibold text-gray-900 flex items-center gap-2 mb-2"><MapPin size={16}/> {g.zone} <span className="text-sm font-normal text-gray-400">· {g.leads.length}</span></h2>
          <div className="grid lg:grid-cols-2 gap-3">{g.leads.map(l => <LeadCard key={l.id} lead={l} access={access} compact/>)}</div>
        </section>
      ))}
    </div>
  );
}

/* ── Todos los negocios ─────────────────────────────────────── */
function LeadsView({ access, campaignId, setCampaignId }: { access: Access; campaignId: string; setCampaignId: (v: string) => void }) {
  const [stage, setStage] = useState('');
  const [search, setSearch] = useState('');
  const { data: campaigns } = useQuery<Campaign[]>({ queryKey: ['prospecting-campaigns'], queryFn: () => api.get('/prospecting/campaigns').then(r => r.data) });
  const params = useMemo(() => ({ ...(campaignId ? { campaign_id: campaignId } : {}), ...(stage ? { stage } : {}), ...(search.trim().length > 1 ? { search: search.trim() } : {}) }), [campaignId, stage, search]);
  const { data, isLoading } = useQuery<Lead[]>({ queryKey: ['prospecting-leads', params], queryFn: () => api.get('/prospecting/leads', { params }).then(r => r.data) });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
          <input className="input w-full pl-9" placeholder="Buscar por nombre" value={search} onChange={e => setSearch(e.target.value)}/>
        </div>
        <select className="input w-auto" value={campaignId} onChange={e => setCampaignId(e.target.value)}>
          <option value="">Todas las búsquedas</option>
          {(campaigns ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select className="input w-auto" value={stage} onChange={e => setStage(e.target.value)}>
          <option value="">Todos los estados</option>
          {Object.entries(STAGE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </div>
      {isLoading && <div className="card p-8 text-center text-gray-400"><Loader2 className="animate-spin mx-auto"/></div>}
      {!isLoading && !data?.length && <div className="card p-8 text-center text-sm text-gray-500">No hay negocios con ese filtro.</div>}
      <div className="grid lg:grid-cols-2 gap-3">{(data ?? []).map(l => <LeadCard key={l.id} lead={l} access={access}/>)}</div>
    </div>
  );
}

export default function ProspectingPage() {
  const [tab, setTab] = useState<'ruta' | 'negocios' | 'busquedas' | 'secuencia' | 'asistente'>('ruta');
  const [campaignId, setCampaignId] = useState('');
  const [seqId, setSeqId] = useState('');
  const [pending, setPending] = useState<PendingLead | null>(null);
  const [assist, setAssist] = useState<{ id: string; name: string; n: number; mode?: 'review' } | null>(null);
  const seqNav = useMemo(() => ({ open: (id: string, lead?: PendingLead) => { setSeqId(id); setPending(lead ?? null); setTab('secuencia'); } }), []);
  const { data: access, isLoading, error } = useQuery<Access>({ queryKey: ['prospecting-access'], queryFn: () => api.get('/prospecting/access').then(r => r.data), retry: false });

  if (isLoading) return <div className="p-6"><Loader2 className="animate-spin text-gray-400"/></div>;
  if ((error as any)?.response?.status === 403 || !access?.enabled) return (
    <div className="p-6"><div className="card p-8 text-center max-w-md mx-auto">
      <Lock size={22} className="mx-auto text-gray-400 mb-3"/>
      <p className="text-sm text-gray-700 font-medium">{access && !access.enabled ? 'La prospección no está activada en esta instalación.' : 'La prospección solo la puede ver el administrador.'}</p>
    </div></div>
  );
  const TABS = [{ key: 'ruta', label: 'Ruta de hoy', Icon: Route }, { key: 'negocios', label: 'Negocios', Icon: MapPin }, { key: 'busquedas', label: 'Búsquedas', Icon: Search }, { key: 'secuencia', label: 'Campañas de correo', Icon: ListOrdered }, { key: 'asistente', label: 'Crear campaña con el asistente', Icon: Sparkles }] as const;
  return (
    <SeqNav.Provider value={seqNav}>
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2"><Radar size={20}/> Prospección</h1>
        <p className="text-sm text-gray-500 mt-0.5">Busca negocios por tipo y zona, se queda con los que encajan y te prepara la ruta para visitarlos. Solo reciben mensajes los que estén en una campaña de correo que hayas aprobado.</p>
      </div>
      {!access.ready ? (
        <div className="card p-5 text-sm text-amber-800 bg-amber-50 border border-amber-200 flex gap-2"><AlertTriangle size={16} className="flex-shrink-0 mt-0.5"/> Falta crear las tablas en la base de datos (migración 041). Hasta entonces no se puede guardar nada.</div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {TABS.map(t => (
              <button key={t.key} type="button" onClick={() => setTab(t.key)} aria-current={tab === t.key ? 'page' : undefined}
                className={tab === t.key ? 'btn-primary' : 'btn-outline'}><t.Icon size={15}/> {t.label}</button>
            ))}
          </div>
          {tab === 'ruta' && <RouteView access={access}/>}
          {tab === 'negocios' && <LeadsView access={access} campaignId={campaignId} setCampaignId={setCampaignId}/>}
          {tab === 'busquedas' && <Campaigns access={access} onSee={id => { setCampaignId(id); setTab('negocios'); }} onAssist={c => { setAssist({ ...c, n: Date.now() }); setTab('asistente'); }}/>}
          {tab === 'asistente' && (access.sequences && access.ai ? <AssistantTab search={assist} onUsed={() => setAssist(null)} onPickSearch={() => setTab('busquedas')}/> : <div className="card p-5 text-sm text-amber-800 bg-amber-50 border border-amber-200">{access.ai ? 'Falta actualizar la base de datos para las campañas de correo.' : 'Falta la clave de Claude o de OpenAI (Configuración → Integraciones).'}</div>)}
          {tab === 'secuencia' && <SequenceTab ready={!!access.sequences} seqId={seqId} setSeqId={setSeqId} pending={pending} clearPending={() => setPending(null)}/>}
        </>
      )}
    </div>
    </SeqNav.Provider>
  );
}
