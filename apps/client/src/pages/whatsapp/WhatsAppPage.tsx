import { useState, useRef, useEffect } from 'react';
import CostLine, { CostChip } from '@/pages/costs/CostLine';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import LinksStats from './LinksStats';
import { ChatTabs } from './CampaignsPage';
import { formatDate, formatDateTime } from '@/lib/utils';
import {
  Send, Bot, BotOff, Plus, Search, MessageSquare, ChevronLeft,
  LayoutTemplate, Trash2, X, Check, Loader2, Phone, AlertCircle,
  Image as ImageIcon, Mic, FileText, UserPlus, BadgeCheck,
} from 'lucide-react';

/* ─── Types ────────────────────────────────────────────── */
/** Convierte en enlaces pulsables las direcciones web, correos y teléfonos que aparecen en un mensaje. */
const LINK_RE = /(https?:\/\/[^\s<]+|www\.[^\s<]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/gi;
function Linkified({ text }: { text: string }) {
  const parts = String(text ?? '').split(LINK_RE);
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 0) return part;
        // La puntuación final («…visita https://x.com.») no forma parte del enlace.
        const trail = /[.,;:!?)\]]+$/.exec(part)?.[0] ?? '';
        const core = trail ? part.slice(0, -trail.length) : part;
        const href = core.includes('@') && !/^https?:|^www\./i.test(core) ? `mailto:${core}` : /^www\./i.test(core) ? `https://${core}` : core;
        return (
          <span key={i}>
            <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:opacity-80"
              onClick={e => e.stopPropagation()}>{core}</a>{trail}
          </span>
        );
      })}
    </>
  );
}

interface Conversation {
  id: string;
  phone: string;
  last_message: string | null;
  last_message_at: string;
  unread_count: number;
  ai_agent_enabled: boolean;
  ai_autoreply_disabled: boolean;
  client: { id: string; name: string; email: string } | null;
  contact_data?: ContactData | null;
}

/** Datos que el contacto ha ido dando en la conversación, antes de convertirlo en cliente. */
interface ContactData { name?: string; email?: string; phone?: string; company?: string; city?: string; address?: string; interest?: string; business?: string; need?: string; tools?: string; volume?: string; urgency?: string; budget?: string; notes?: string; pipeline?: string; _updated_at?: string; _lead_at?: string;
  origin?: { slug: string; label: string; utm_source?: string; utm_medium?: string; utm_campaign?: string; utm_content?: string; privacy_at?: string; at?: string } | null; }
interface PipelineOpt { key: string; label: string; tag: string; when: string; }

/** Nombre a mostrar: el del cliente, si no el que ha dicho en el chat, y si no el teléfono. */
/** Las conversaciones del chat de la web llevan «web:<id>» donde las de WhatsApp llevan el teléfono. */
const isWeb = (c: { phone?: string }) => String(c.phone ?? '').startsWith('web:');
const displayName = (c: Conversation) => c.client?.name || c.contact_data?.name?.trim() || (isWeb(c) ? `Visitante web · ${c.phone.slice(4, 10)}` : c.phone);

interface Message {
  id: string;
  direction: 'inbound' | 'outbound';
  content: string;
  template_name: string | null;
  message_type: string;
  status: string;
  created_at: string;
  media_url: string | null;
  media_mime_type: string | null;
  is_ai: boolean;
}

interface Template {
  id?: string;
  name: string;
  status?: string;
  category?: string;
  language?: string;
  components?: any[];
}

/* ─── Helpers ──────────────────────────────────────────── */
function Avatar({ name, size = 9 }: { name: string; size?: number }) {
  const initials = name.split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase();
  return (
    <div className={`w-${size} h-${size} rounded-full flex items-center justify-center text-white font-bold text-sm shrink-0`}
      style={{ background: 'var(--primary)', fontSize: size < 9 ? 10 : 13 }}>
      {initials}
    </div>
  );
}

/* ─── Template selector modal ─────────────────────────── */
function TemplatePicker({ onSelect, onClose }: {
  onSelect: (name: string, params: string[]) => void;
  onClose: () => void;
}) {
  const { data: templates = [], isLoading } = useQuery<Template[]>({
    queryKey: ['wa-templates'],
    queryFn: () => api.get('/whatsapp-inbox/templates').then(r => r.data),
  });

  const [selected, setSelected] = useState<Template | null>(null);
  const [params, setParams] = useState<string[]>([]);

  const ready = templates.filter(t => t.status === 'APPROVED' || !t.status);

  const bodyComponent = selected?.components?.find((c: any) => c.type === 'BODY');
  const paramCount = (bodyComponent?.text?.match(/\{\{[0-9]+\}\}/g) ?? []).length;

  useEffect(() => {
    setParams(Array(paramCount).fill(''));
  }, [paramCount]);

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[80vh] flex flex-col">
        <div className="flex justify-between items-center px-5 py-4 border-b border-gray-100 shrink-0">
          <h3 className="font-bold text-gray-900">Seleccionar plantilla</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={18}/></button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {isLoading && <p className="text-sm text-gray-400 text-center py-8">Cargando plantillas…</p>}
          {!isLoading && ready.length === 0 && (
            <p className="text-sm text-gray-400 text-center py-8">No hay plantillas aprobadas en YCloud.</p>
          )}
          <div className="space-y-2">
            {ready.map(t => (
              <button key={t.name} onClick={() => setSelected(t)}
                className={`w-full text-left p-3 rounded-xl border transition-colors ${selected?.name === t.name ? 'border-[var(--primary)] bg-[var(--primary-light)]' : 'border-gray-100 hover:border-gray-200 bg-gray-50'}`}>
                <div className="font-medium text-sm text-gray-900">{t.name}</div>
                {t.category && <div className="text-xs text-gray-400 mt-0.5">{t.category} · {t.language}</div>}
                {t.components?.find((c: any) => c.type === 'BODY') && (
                  <div className="text-xs text-gray-500 mt-1 line-clamp-2">
                    {t.components.find((c: any) => c.type === 'BODY').text}
                  </div>
                )}
              </button>
            ))}
          </div>

          {selected && paramCount > 0 && (
            <div className="mt-4 p-4 rounded-xl bg-blue-50 border border-blue-100">
              <p className="text-xs font-semibold text-blue-700 mb-3">Parámetros de la plantilla</p>
              {Array.from({ length: paramCount }).map((_, i) => (
                <div key={i} className="mb-2">
                  <label className="text-xs text-gray-500 mb-1 block">{'{{' + (i + 1) + '}}'}</label>
                  <input value={params[i] ?? ''} onChange={e => setParams(p => { const n = [...p]; n[i] = e.target.value; return n; })}
                    className="input text-sm" placeholder={`Valor para el parámetro ${i + 1}`}/>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100 shrink-0">
          <button onClick={onClose} className="btn-ghost">Cancelar</button>
          <button disabled={!selected} onClick={() => selected && onSelect(selected.name, params)}
            className="btn-primary disabled:opacity-40">
            Enviar plantilla
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─── Template manager ────────────────────────────────── */
function TemplateManager({ onBack }: { onBack: () => void }) {
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', category: 'MARKETING', language: 'es_ES', body: '', footer: '' });

  const { data: templates = [], isLoading } = useQuery<Template[]>({
    queryKey: ['wa-templates'],
    queryFn: () => api.get('/whatsapp-inbox/templates').then(r => r.data),
  });

  const create = useMutation({
    mutationFn: () => api.post('/whatsapp-inbox/templates', {
      name: form.name,
      category: form.category,
      language: form.language,
      components: [
        { type: 'BODY', text: form.body },
        ...(form.footer ? [{ type: 'FOOTER', text: form.footer }] : []),
      ],
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['wa-templates'] }); setCreating(false); },
  });

  const del = useMutation({
    mutationFn: (name: string) => api.delete(`/whatsapp-inbox/templates/${name}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['wa-templates'] }),
  });

  const statusColor: Record<string, string> = {
    APPROVED: 'bg-green-50 text-green-700 border-green-200',
    PENDING:  'bg-yellow-50 text-yellow-700 border-yellow-200',
    REJECTED: 'bg-red-50 text-red-700 border-red-200',
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-100 shrink-0">
        <button onClick={onBack} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><ChevronLeft size={18}/></button>
        <h2 className="font-bold text-gray-900 text-sm">Plantillas WhatsApp</h2>
        <button onClick={() => setCreating(true)} className="ml-auto btn-primary py-1.5 px-3 text-xs">
          <Plus size={13}/> Nueva
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-2">
        {isLoading && <p className="text-sm text-gray-400 text-center py-8">Cargando…</p>}
        {!isLoading && templates.length === 0 && (
          <div className="text-center py-12 text-gray-400">
            <LayoutTemplate size={32} className="mx-auto mb-3 opacity-30"/>
            <p className="text-sm">Sin plantillas aún</p>
            <p className="text-xs mt-1">Crea una plantilla y envíala a revisión de Meta</p>
          </div>
        )}
        {templates.map(t => (
          <div key={t.name} className="p-4 rounded-xl border border-gray-100 bg-white">
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm text-gray-900">{t.name}</span>
                  {t.status && (
                    <span className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${statusColor[t.status] ?? 'bg-gray-50 text-gray-500 border-gray-200'}`}>
                      {t.status}
                    </span>
                  )}
                </div>
                <div className="text-xs text-gray-400 mt-0.5">{t.category} · {t.language}</div>
                {t.components?.find((c: any) => c.type === 'BODY') && (
                  <p className="text-xs text-gray-600 mt-2 leading-relaxed">
                    {t.components.find((c: any) => c.type === 'BODY').text}
                  </p>
                )}
              </div>
              <button onClick={() => confirm(`¿Eliminar plantilla "${t.name}"?`) && del.mutate(t.name)}
                className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors shrink-0">
                <Trash2 size={14}/>
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Modal crear plantilla */}
      {creating && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg">
            <div className="flex justify-between items-center px-5 py-4 border-b border-gray-100">
              <h3 className="font-bold text-gray-900">Nueva plantilla</h3>
              <button onClick={() => setCreating(false)} className="text-gray-400"><X size={18}/></button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="label">Nombre (snake_case, sin espacios)</label>
                  <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value.toLowerCase().replace(/\s/g, '_') }))}
                    className="input" placeholder="mi_plantilla_bienvenida"/>
                </div>
                <div>
                  <label className="label">Categoría</label>
                  <select value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))} className="input">
                    <option value="MARKETING">Marketing</option>
                    <option value="UTILITY">Utilidad</option>
                    <option value="AUTHENTICATION">Autenticación</option>
                  </select>
                </div>
                <div>
                  <label className="label">Idioma</label>
                  <select value={form.language} onChange={e => setForm(f => ({ ...f, language: e.target.value }))} className="input">
                    <option value="es_ES">Español (ES)</option>
                    <option value="es">Español</option>
                    <option value="en">Inglés</option>
                    <option value="en_US">Inglés (US)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="label">Cuerpo del mensaje *</label>
                <textarea value={form.body} onChange={e => setForm(f => ({ ...f, body: e.target.value }))}
                  rows={4} className="input w-full resize-y"
                  placeholder="Hola {{1}}, tu presupuesto {{2}} está listo. Total: {{3}}€"/>
                <p className="text-xs text-gray-400 mt-1">Usa {'{{1}}'}, {'{{2}}'}, etc. para variables</p>
              </div>
              <div>
                <label className="label">Pie (opcional)</label>
                <input value={form.footer} onChange={e => setForm(f => ({ ...f, footer: e.target.value }))}
                  className="input" placeholder="Responde STOP para darte de baja"/>
              </div>
              <div className="flex justify-end gap-2">
                <button onClick={() => setCreating(false)} className="btn-ghost">Cancelar</button>
                <button onClick={() => create.mutate()} disabled={!form.name || !form.body || create.isPending}
                  className="btn-primary disabled:opacity-40">
                  {create.isPending ? <><Loader2 size={13} className="animate-spin"/> Enviando…</> : 'Crear y enviar a Meta'}
                </button>
              </div>
              {create.isError && <p className="text-xs text-red-500">Error al crear la plantilla.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── New conversation modal ──────────────────────────── */
function NewConversationModal({ onClose, onCreate }: {
  onClose: () => void;
  onCreate: (conv: Conversation) => void;
}) {
  const [phone, setPhone] = useState('');
  const save = useMutation({
    mutationFn: () => api.post('/whatsapp-inbox/conversations', { phone }).then(r => r.data),
    onSuccess: (data) => { onCreate(data); onClose(); },
  });
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
        <h3 className="font-bold text-gray-900 mb-4">Nueva conversación</h3>
        <div className="mb-4">
          <label className="label">Teléfono WhatsApp</label>
          <input value={phone} onChange={e => setPhone(e.target.value)} className="input"
            placeholder="+34600000000" autoFocus/>
        </div>
        {save.isError && <p className="text-xs text-red-500 mb-2">Error al iniciar la conversación.</p>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="btn-ghost">Cancelar</button>
          <button onClick={() => save.mutate()} disabled={!phone || save.isPending} className="btn-primary disabled:opacity-40">
            {save.isPending ? <Loader2 size={13} className="animate-spin"/> : <><Phone size={13}/> Iniciar</>}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─── Convertir contacto de WhatsApp en cliente de facturación ── */
function ConvertToClientModal({ conversationId, initial, onClose, onDone }: {
  conversationId: string;
  initial?: ContactData | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [email, setEmail] = useState(initial?.email ?? '');
  const [company, setCompany] = useState(initial?.company ?? '');
  const [city, setCity] = useState(initial?.city ?? '');
  const [address, setAddress] = useState(initial?.address ?? '');
  const notes = [initial?.interest ? `Interés: ${initial.interest}` : '', initial?.business ? `A qué se dedica: ${initial.business}` : '', initial?.need ? `Qué necesita: ${initial.need}` : '', initial?.tools ? `Cómo lo hacen hoy: ${initial.tools}` : '', initial?.volume ? `Equipo y volumen: ${initial.volume}` : '', initial?.urgency ? `Urgencia: ${initial.urgency}` : '', initial?.budget ? `Presupuesto: ${initial.budget}` : '', initial?.notes ?? ''].filter(Boolean).join('\n');
  const [pipeline, setPipeline] = useState(initial?.pipeline ?? '');
  const { data: pipelines = [] } = useQuery<PipelineOpt[]>({
    queryKey: ['wa-pipelines'], queryFn: () => api.get('/whatsapp-inbox/pipelines').then(r => r.data), staleTime: 600_000,
  });

  const save = useMutation({
    mutationFn: () => api.post(`/whatsapp-inbox/conversations/${conversationId}/convert-to-client`, { name, email, company: company || undefined, city: city || undefined, address: address || undefined, notes: notes || undefined, pipeline: pipeline || undefined }).then(r => r.data),
    onSuccess: () => { onDone(); },
  });

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
        <h3 className="font-bold text-gray-900 mb-4">Convertir en cliente</h3>
        <div className="space-y-3 mb-4">
          <div>
            <label className="label">Nombre</label>
            <input value={name} onChange={e => setName(e.target.value)} className="input" placeholder="Nombre del cliente" autoFocus/>
          </div>
          <div>
            <label className="label">Email</label>
            <input value={email} onChange={e => setEmail(e.target.value)} type="email" className="input" placeholder="cliente@ejemplo.com"/>
          </div>
          <div>
            <label className="label">Empresa (opcional)</label>
            <input value={company} onChange={e => setCompany(e.target.value)} className="input"/>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Ciudad</label>
              <input value={city} onChange={e => setCity(e.target.value)} className="input"/>
            </div>
            <div>
              <label className="label">Dirección</label>
              <input value={address} onChange={e => setAddress(e.target.value)} className="input"/>
            </div>
          </div>
          <div>
            <label className="label">Pipeline en Systeme.io</label>
            <select value={pipeline} onChange={e => setPipeline(e.target.value)} className="input">
              <option value="">Elegir automáticamente (consultoría)</option>
              {pipelines.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
            <p className="text-xs text-gray-400 mt-1">
              {pipeline ? pipelines.find(p => p.key === pipeline)?.when : 'Al crear el cliente se envía a Systeme.io con la etiqueta de este pipeline.'}
              {initial?.pipeline && pipeline === initial.pipeline ? ' Es el que propuso el agente.' : ''}
            </p>
          </div>
          {initial && (initial.name || initial.email) && (
            <p className="text-xs text-gray-400">Datos rellenados con lo que ha dicho en la conversación. Revísalos antes de crear el cliente.</p>
          )}
        </div>
        {save.isError && <p className="text-xs text-red-500 mb-2">No se pudo crear el cliente (revisa que el email no esté ya en uso).</p>}
        {save.isSuccess && (
          <div className={`text-sm rounded-lg px-3 py-2.5 mb-3 border ${save.data?.systeme?.ok ? 'bg-emerald-50 border-emerald-100 text-emerald-800' : 'bg-amber-50 border-amber-100 text-amber-800'}`}>
            <p className="font-semibold">Cliente creado.</p>
            {save.data?.systeme?.ok
              ? <p>Enviado a Systeme.io en el pipeline «{save.data?.pipeline?.label}» (etiqueta {save.data?.pipeline?.tag}).</p>
              : <p>No se ha enviado a Systeme.io: {save.data?.systeme?.error ?? 'error desconocido'}.</p>}
          </div>
        )}
        {save.isSuccess ? (
          <div className="flex justify-end"><button onClick={onClose} className="btn-primary">Cerrar</button></div>
        ) : (
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="btn-ghost">Cancelar</button>
          <button onClick={() => save.mutate()} disabled={!name || !email || save.isPending} className="btn-primary disabled:opacity-40">
            {save.isPending ? <Loader2 size={13} className="animate-spin"/> : <><UserPlus size={13}/> Crear y vincular</>}
          </button>
        </div>
        )}
      </div>
    </div>
  );
}

/* ─── Ficha lateral: lo que el contacto ha dicho de sí mismo ─── */
const CONTACT_ROWS: { key: keyof ContactData; label: string; multiline?: boolean }[] = [
  { key: 'name', label: 'Nombre' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Teléfono' },
  { key: 'company', label: 'Empresa' },
  { key: 'city', label: 'Ciudad' },
  { key: 'address', label: 'Dirección' },
  { key: 'interest', label: 'Qué le interesa', multiline: true },
  { key: 'business', label: 'A qué se dedica', multiline: true },
  { key: 'need', label: 'Qué necesita', multiline: true },
  { key: 'tools', label: 'Cómo lo hacen hoy / herramientas', multiline: true },
  { key: 'volume', label: 'Equipo y volumen' },
  { key: 'urgency', label: 'Urgencia' },
  { key: 'budget', label: 'Presupuesto' },
  { key: 'notes', label: 'Notas', multiline: true },
];

/** Aviso de seguridad: el agente ha bloqueado a este contacto (código de programación o intento de manipulación). */
function BlockedNotice({ data }: { data: any }) {
  const b = data?._blocked;
  if (!b) return null;
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 p-3" role="alert">
      <p className="text-xs font-bold text-red-700 uppercase">Contacto bloqueado</p>
      <p className="text-xs text-red-800 mt-1">{b.reason}. El agente ya no le contesta.</p>
      {b.sample && <p className="text-[11px] text-red-700/80 mt-1 font-mono break-words line-clamp-3">{b.sample}</p>}
      <p className="text-[11px] text-gray-600 mt-2">Para desbloquearlo, vuelve a activar el agente en esta conversación.</p>
    </div>
  );
}

/** Llamada telefónica que el agente ha dejado pendiente (precio o bonificación de una formación). */
function CallRequestNotice({ convId, data }: { convId: string; data: any }) {
  const qc = useQueryClient();
  const done = useMutation({
    mutationFn: () => api.put(`/whatsapp-inbox/conversations/${convId}/call-done`),
    onSuccess: () => qc.invalidateQueries(),
  });
  const c = data?._call_request;
  if (!c || c.done_at) return null;
  return (
    <div className="rounded-lg border border-violet-200 bg-violet-50 p-3">
      <p className="text-xs font-bold text-violet-700 uppercase">Llamar por teléfono</p>
      <p className="text-sm text-gray-800 mt-1">{c.about || 'Quiere que le llames'}</p>
      <p className="text-xs text-gray-600 mt-1">
        {[c.phone, c.email || 'sin correo', c.when ? `Mejor: ${c.when}` : null, c.company].filter(Boolean).join(' · ')}
      </p>
      <button type="button" onClick={() => done.mutate()} disabled={done.isPending} className="btn-ghost text-xs py-1 px-2 mt-2">
        {done.isPending ? 'Guardando…' : 'Ya le he llamado'}
      </button>
    </div>
  );
}

function OriginBlock({ origin }: { origin: ContactData['origin'] }) {
  if (!origin?.label) return null;
  const utm = [origin.utm_campaign && `campaña: ${origin.utm_campaign}`, origin.utm_source && `fuente: ${origin.utm_source}`,
    origin.utm_medium && `medio: ${origin.utm_medium}`, origin.utm_content && `contenido: ${origin.utm_content}`].filter(Boolean).join(' · ');
  return (
    <div>
      <p className="text-[11px] font-semibold text-gray-400 uppercase">Origen</p>
      <p className="text-sm text-gray-800">{origin.label}</p>
      {utm && <p className="text-xs text-gray-400 break-words">{utm}</p>}
      {origin.at && <p className="text-[11px] text-gray-400">Entró el {formatDateTime(origin.at)}</p>}
      {origin.privacy_at && <p className="text-[11px] text-emerald-700">Aceptó la política de privacidad el {formatDateTime(origin.privacy_at)}</p>}
    </div>
  );
}

interface PendingCampaign { contact_id: string; campaign_id: string; campaign_name: string; goal_label: string; default_value: number | null; currency: string }

/** «Ha cerrado»: solo aparece si esta conversación está en alguna campaña y todavía no cuenta como conversión. */
function CampaignClose({ convId }: { convId: string }) {
  const qc = useQueryClient();
  const { data: pending = [] } = useQuery<PendingCampaign[]>({
    queryKey: ['wa-conv-campaigns', convId],
    queryFn: () => api.get(`/whatsapp-inbox/conversations/${convId}/campaigns`).then(r => (Array.isArray(r.data) ? r.data : [])).catch(() => []),
    staleTime: 30000,
  });
  const [values, setValues] = useState<Record<string, string>>({});
  const close = useMutation({
    mutationFn: (p: PendingCampaign) => {
      const text = (values[p.contact_id] ?? (p.default_value != null ? String(p.default_value) : '')).trim().replace(',', '.');
      return api.put(`/whatsapp-inbox/conversations/${convId}/closed`, { contact_id: p.contact_id, value: text === '' ? null : text });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['wa-conv-campaigns', convId] }); qc.invalidateQueries({ queryKey: ['campaigns'] }); },
  });
  if (!pending.length) return null;
  return (
    <div className="p-4 border-t border-gray-100 bg-white space-y-3">
      <p className="text-xs font-bold uppercase tracking-wide text-gray-400">Campaña</p>
      {pending.map(p => (
        <div key={p.contact_id} className="space-y-1.5">
          <p className="text-xs text-gray-600 break-words">Está en «{p.campaign_name}». Objetivo: {p.goal_label}.</p>
          <div className="flex items-center gap-2">
            <input aria-label={`Importe del cierre en ${p.campaign_name} (opcional)`} inputMode="decimal" className="input text-sm py-1.5 min-w-0 flex-1" placeholder={`Importe ${p.currency}`}
              value={values[p.contact_id] ?? (p.default_value != null ? String(p.default_value).replace('.', ',') : '')} onChange={e => setValues(v => ({ ...v, [p.contact_id]: e.target.value }))}/>
            <button type="button" className="btn-outline text-sm shrink-0 whitespace-nowrap" disabled={close.isPending} onClick={() => close.mutate(p)}>
              {close.isPending ? <Loader2 size={14} className="animate-spin"/> : <BadgeCheck size={14}/>} Ha cerrado
            </button>
          </div>
        </div>
      ))}
      {close.isError && <p className="text-xs text-red-500 break-words">{(close.error as any)?.response?.data?.message ?? 'No se ha podido marcar.'}</p>}
      <p className="text-[11px] text-gray-400">Cuenta como conversión de la campaña y deja de recibir su secuencia.</p>
    </div>
  );
}

function ContactPanel({ conv, onConvert }: { conv: Conversation; onConvert: () => void }) {
  const qc = useQueryClient();
  const data = conv.contact_data ?? {};
  const [editing, setEditing] = useState<keyof ContactData | null>(null);
  const [value, setValue] = useState('');

  const save = useMutation({
    mutationFn: (patch: Partial<ContactData>) => api.put(`/whatsapp-inbox/conversations/${conv.id}/contact-data`, patch),
    onSuccess: () => { setEditing(null); qc.invalidateQueries({ queryKey: ['wa-conversations'] }); },
  });

  const filled = CONTACT_ROWS.filter(r => r.key !== 'notes' && String(data[r.key] ?? '').trim()).length;

  return (
    <aside className="hidden lg:flex flex-col w-72 shrink-0 border-l border-gray-100 bg-gray-50/60 overflow-y-auto">
      <div className="px-4 py-3 border-b border-gray-100 bg-white">
        <p className="text-xs font-bold uppercase tracking-wide text-gray-400">Ficha del contacto</p>
        <p className="text-sm font-semibold text-gray-900 mt-1 truncate">{displayName(conv)}</p>
        <p className="text-xs text-gray-400">{isWeb(conv) ? 'Chat de la web' : conv.phone}</p>
      </div>

      <div className="p-4 space-y-3 flex-1">
        <CostLine conversationId={conv.id}/>
        {conv.client ? (
          <>
            <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg px-3 py-2">Ya es cliente.</p>
            <dl className="space-y-2">
              <div><dt className="text-[11px] font-semibold text-gray-400 uppercase">Nombre</dt><dd className="text-sm text-gray-800">{conv.client.name}</dd></div>
              <div><dt className="text-[11px] font-semibold text-gray-400 uppercase">Email</dt><dd className="text-sm text-gray-800 break-all">{conv.client.email}</dd></div>
            </dl>
            <BlockedNotice data={data}/>
            <CallRequestNotice convId={conv.id} data={data}/>
            <OriginBlock origin={data.origin}/>
            <a href={`/clients/${conv.client.id}`} className="btn-ghost text-xs w-full justify-center">Abrir la ficha del cliente</a>
          </>
        ) : (
          <>
            <p className="text-xs text-gray-500">
              {filled === 0
                ? 'Todavía no ha dado ningún dato. Lo que diga de sí mismo se irá apuntando aquí solo.'
                : 'Datos recogidos de lo que ha dicho en el chat. Pulsa uno para corregirlo.'}
            </p>
            <dl className="space-y-2">
              {CONTACT_ROWS.map(r => {
                const v = String(data[r.key] ?? '').trim();
                return (
                  <div key={r.key}>
                    <dt className="text-[11px] font-semibold text-gray-400 uppercase">{r.label}</dt>
                    {editing === r.key ? (
                      <dd className="mt-1">
                        {r.multiline
                          ? <textarea autoFocus value={value} onChange={e => setValue(e.target.value)} rows={3} className="input text-sm"/>
                          : <input autoFocus value={value} onChange={e => setValue(e.target.value)} className="input text-sm py-1.5"
                              onKeyDown={e => { if (e.key === 'Enter') save.mutate({ [r.key]: value }); if (e.key === 'Escape') setEditing(null); }}/>}
                        <div className="flex gap-2 mt-1">
                          <button type="button" onClick={() => save.mutate({ [r.key]: value })} disabled={save.isPending} className="btn-primary text-xs py-1 px-2.5">Guardar</button>
                          <button type="button" onClick={() => setEditing(null)} className="btn-ghost text-xs py-1 px-2.5">Cancelar</button>
                        </div>
                      </dd>
                    ) : (
                      <dd>
                        <button type="button" onClick={() => { setEditing(r.key); setValue(v); }}
                          className={`text-sm text-left w-full break-words hover:underline ${v ? 'text-gray-800' : 'text-gray-300'}`}>
                          {v || 'Sin dato'}
                        </button>
                      </dd>
                    )}
                  </div>
                );
              })}
            </dl>
            <BlockedNotice data={data}/>
            <CallRequestNotice convId={conv.id} data={data}/>
            <OriginBlock origin={data.origin}/>
            {data.pipeline && (
              <div>
                <p className="text-[11px] font-semibold text-gray-400 uppercase">Pipeline que propone el agente</p>
                <p className="text-sm text-gray-800">{data.pipeline}</p>
              </div>
            )}
            {data._lead_at && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                Ha dado sus datos. Está pendiente de que lo conviertas en cliente; hasta entonces no se envía a Systeme.io.
              </p>
            )}
            {save.isError && <p className="text-xs text-red-500">{(save.error as any)?.response?.data?.message ?? 'No se ha podido guardar.'}</p>}
            {data._updated_at && <p className="text-[11px] text-gray-400">Actualizado el {formatDateTime(data._updated_at)}</p>}
          </>
        )}
      </div>

      <CampaignClose convId={conv.id}/>

      {!conv.client && (
        <div className="p-4 border-t border-gray-100 bg-white">
          <button type="button" onClick={onConvert} className="btn-primary text-sm w-full justify-center">
            <UserPlus size={14}/> Convertir en cliente
          </button>
          <p className="text-[11px] text-gray-400 mt-2 text-center">Se abrirá con estos datos ya rellenados. Al crearlo se envía a Systeme.io.</p>
        </div>
      )}
    </aside>
  );
}

/* ─── Contenido multimedia (imagen/audio/documento) ───── */
function MediaContent({ message }: { message: Message }) {
  const isDirectUrl = !!message.media_url && /^https?:\/\//.test(message.media_url);

  if (message.message_type === 'image') {
    return (
      <div>
        {isDirectUrl ? (
          <img src={message.media_url!} alt={message.content || 'Imagen'} className="rounded-lg max-w-full mb-1"/>
        ) : (
          <div className="flex items-center gap-2 text-xs opacity-70 mb-1">
            <ImageIcon size={14}/> Imagen recibida
          </div>
        )}
        {message.content && <p className="whitespace-pre-wrap break-words"><Linkified text={message.content}/></p>}
      </div>
    );
  }

  if (message.message_type === 'audio') {
    return isDirectUrl ? (
      <audio controls src={message.media_url!} className="max-w-full"/>
    ) : (
      <div className="flex items-center gap-2 text-xs opacity-70"><Mic size={14}/> Nota de voz recibida</div>
    );
  }

  // document
  return isDirectUrl ? (
    <a href={message.media_url!} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm underline">
      <FileText size={14}/> {message.content || 'Documento'}
    </a>
  ) : (
    <div className="flex items-center gap-2 text-xs opacity-70"><FileText size={14}/> Documento recibido</div>
  );
}

/* ─── Conversation view ───────────────────────────────── */
function ConversationView({ conv, onBack }: { conv: Conversation; onBack: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [showTemplates, setShowTemplates] = useState(false);
  const [showConvert, setShowConvert] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const { data: messages = [] } = useQuery<Message[]>({
    queryKey: ['wa-messages', conv.id],
    queryFn: () => api.get(`/whatsapp-inbox/conversations/${conv.id}/messages`).then(r => r.data),
    refetchInterval: 5000,
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const sendText = useMutation({
    mutationFn: () => api.post(`/whatsapp-inbox/conversations/${conv.id}/send-text`, { text }),
    onSuccess: () => { setText(''); qc.invalidateQueries({ queryKey: ['wa-messages', conv.id] }); qc.invalidateQueries({ queryKey: ['wa-conversations'] }); },
  });

  const sendTemplate = useMutation({
    mutationFn: ({ name, params }: { name: string; params: string[] }) =>
      api.post(`/whatsapp-inbox/conversations/${conv.id}/send-template`, { template_name: name, params }),
    onSuccess: () => { setShowTemplates(false); qc.invalidateQueries({ queryKey: ['wa-messages', conv.id] }); },
  });

  const removeConv = useMutation({
    mutationFn: () => api.delete(`/whatsapp-inbox/conversations/${conv.id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['wa-conversations'] }); onBack(); },
  });
  const toggleAi = useMutation({
    mutationFn: (enabled: boolean) =>
      api.put(`/whatsapp-inbox/conversations/${conv.id}/ai-agent`, { enabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['wa-conversations'] }),
  });

  // "Activo" refleja el estado real: si el bot llegó al límite de respuestas o hizo
  // handoff, ai_agent_enabled sigue en true pero ya no responde — mostrarlo como apagado
  // para que un solo click (toggleAi.mutate(true)) lo reactive de verdad.
  const aiEnabled = conv.ai_agent_enabled && !conv.ai_autoreply_disabled;

  const statusIcon = (s: string) => {
    if (s === 'read') return <span className="text-blue-400 text-[10px]">✓✓</span>;
    if (s === 'delivered') return <span className="text-gray-400 text-[10px]">✓✓</span>;
    return <span className="text-gray-300 text-[10px]">✓</span>;
  };

  return (
    <div className="flex h-full min-w-0">
    <div className="flex flex-col h-full flex-1 min-w-0">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-100 shrink-0 bg-white">
        <button onClick={onBack} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 md:hidden">
          <ChevronLeft size={18}/>
        </button>
        <Avatar name={displayName(conv)} size={9}/>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-sm text-gray-900 truncate">
            {displayName(conv)}
          </div>
          {displayName(conv) !== conv.phone && <div className="text-xs text-gray-400 truncate">{isWeb(conv) ? 'Chat de la web' : conv.phone}{!conv.client ? ' · sin convertir en cliente' : ''}</div>}
        </div>
        {!conv.client && (
          <button
            onClick={() => setShowConvert(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-gray-200 text-gray-600 hover:border-gray-300 transition-all"
            title="Crear un cliente de facturación a partir de este contacto">
            <UserPlus size={13}/> Convertir en cliente
          </button>
        )}
        {/* Agente IA toggle */}
        <CostChip conversationId={conv.id}/>
        <button
          onClick={() => toggleAi.mutate(!aiEnabled)}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${aiEnabled ? 'bg-purple-50 border-purple-200 text-purple-700' : 'bg-gray-50 border-gray-200 text-gray-500 hover:border-gray-300'}`}
          title={aiEnabled ? 'Agente IA activo — click para desactivar' : 'Activar agente IA'}>
          {aiEnabled ? <Bot size={13}/> : <BotOff size={13}/>}
          {aiEnabled ? 'IA activa' : 'IA off'}
        </button>
        <button type="button" disabled={removeConv.isPending}
          onClick={() => window.confirm(`¿Eliminar la conversación con ${displayName(conv)}? Se borran todos sus mensajes y no se puede deshacer.${conv.client ? ' El cliente y sus facturas no se tocan.' : ''}`) && removeConv.mutate()}
          className="p-2 rounded-full text-gray-400 hover:text-red-600 hover:bg-red-50" title="Eliminar esta conversación" aria-label={`Eliminar la conversación con ${displayName(conv)}`}>
          <Trash2 size={15}/>
        </button>
      </div>
      {removeConv.isError && <p className="mx-4 mt-2 text-xs text-red-600" role="alert">No se ha podido eliminar la conversación. Inténtalo de nuevo.</p>}

      {aiEnabled && (
        <div className="mx-4 mt-2 px-3 py-2 rounded-lg bg-purple-50 border border-purple-100 text-xs text-purple-700 flex items-center gap-2 shrink-0">
          <Bot size={13}/>
          El agente IA responderá automáticamente a los mensajes entrantes.
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2">
        {messages.length === 0 && (
          <div className="text-center py-12 text-gray-400">
            <MessageSquare size={32} className="mx-auto mb-3 opacity-30"/>
            <p className="text-sm">Sin mensajes aún</p>
            <p className="text-xs mt-1">Envía una plantilla para iniciar la conversación</p>
          </div>
        )}
        {messages.map(m => (
          <div key={m.id} className={`flex ${m.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[75%] px-3.5 py-2 rounded-2xl text-sm leading-relaxed ${
              m.direction === 'outbound'
                ? 'bg-[var(--primary)] text-white rounded-br-sm'
                : 'bg-white border border-gray-100 text-gray-800 rounded-bl-sm shadow-xs'
            }`}>
              {m.template_name && (
                <div className={`text-[10px] mb-1 font-medium ${m.direction === 'outbound' ? 'text-white/70' : 'text-gray-400'}`}>
                  Plantilla: {m.template_name}
                </div>
              )}
              {m.is_ai && (
                <div className={`flex items-center gap-1 text-[10px] mb-1 font-medium ${m.direction === 'outbound' ? 'text-white/70' : 'text-gray-400'}`}>
                  <Bot size={11}/> Agente IA
                </div>
              )}
              {['image', 'audio', 'document'].includes(m.message_type) ? (
                <MediaContent message={m}/>
              ) : (
                <p className="whitespace-pre-wrap break-words"><Linkified text={m.content}/></p>
              )}
              <div className={`flex items-center gap-1 mt-1 ${m.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}>
                <span className={`text-[10px] ${m.direction === 'outbound' ? 'text-white/60' : 'text-gray-400'}`}>
                  {new Date(m.created_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
                </span>
                {m.direction === 'outbound' && statusIcon(m.status)}
              </div>
            </div>
          </div>
        ))}
        <div ref={bottomRef}/>
      </div>

      {/* Input */}
      <div className="px-4 py-3 border-t border-gray-100 shrink-0 bg-white">
        <div className="flex items-end gap-2">
          <button onClick={() => setShowTemplates(true)}
            className="p-2 text-gray-400 hover:text-[var(--primary)] hover:bg-[var(--primary-light)] rounded-xl transition-colors shrink-0"
            title="Enviar plantilla">
            <LayoutTemplate size={18}/>
          </button>
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && text.trim()) { e.preventDefault(); sendText.mutate(); } }}
            placeholder="Escribe un mensaje… (Enter para enviar)"
            rows={1}
            className="flex-1 input resize-none py-2.5 leading-snug max-h-28"
            style={{ minHeight: 42 }}
          />
          <button
            onClick={() => text.trim() && sendText.mutate()}
            disabled={!text.trim() || sendText.isPending}
            className="p-2.5 rounded-xl text-white disabled:opacity-40 transition-colors shrink-0"
            style={{ background: 'var(--primary)' }}>
            {sendText.isPending ? <Loader2 size={16} className="animate-spin"/> : <Send size={16}/>}
          </button>
        </div>
      </div>

      {showTemplates && (
        <TemplatePicker
          onSelect={(name, params) => sendTemplate.mutate({ name, params })}
          onClose={() => setShowTemplates(false)}
        />
      )}

      {showConvert && (
        <ConvertToClientModal
          conversationId={conv.id}
          initial={conv.contact_data}
          onClose={() => setShowConvert(false)}
          onDone={() => { qc.invalidateQueries({ queryKey: ['wa-conversations'] }); qc.invalidateQueries({ queryKey: ['clients'] }); }}
        />
      )}
    </div>
    <ContactPanel conv={conv} onConvert={() => setShowConvert(true)}/>
    </div>
  );
}

/* ─── Main page ───────────────────────────────────────── */
export default function WhatsAppPage() {
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [activeConv, setActiveConv] = useState<Conversation | null>(null);
  const [view, setView] = useState<'inbox' | 'templates'>('inbox');
  const [newConvModal, setNewConvModal] = useState(false);

  const { data: conversations = [], isLoading } = useQuery<Conversation[]>({
    queryKey: ['wa-conversations'],
    queryFn: () => api.get('/whatsapp-inbox/conversations').then(r => r.data),
    refetchInterval: 10_000,
  });

  // Deep-link desde otras páginas (p.ej. ficha de cliente): /whatsapp?conv=<id>
  useEffect(() => {
    const convId = searchParams.get('conv');
    if (convId && !activeConv) {
      const target = conversations.find(c => c.id === convId);
      if (target) {
        setActiveConv(target);
        setSearchParams(params => { params.delete('conv'); return params; }, { replace: true });
      }
    }
  }, [conversations, searchParams, activeConv, setSearchParams]);

  const filtered = conversations.filter(c =>
    !search ||
    c.phone.includes(search) ||
    displayName(c).toLowerCase().includes(search.toLowerCase()) ||
    (c.contact_data?.email ?? '').toLowerCase().includes(search.toLowerCase())
  );

  if (view === 'templates') {
    return (
      <div className="glass-pane flex">
        <div className="w-full max-w-md border-r border-gray-100 h-full">
          <TemplateManager onBack={() => setView('inbox')}/>
        </div>
      </div>
    );
  }

  return (
    <div className="glass-pane flex">
      {/* ── Columna izquierda: lista conversaciones ── */}
      <div className={`flex flex-col border-r border-gray-100 shrink-0 ${activeConv ? 'hidden md:flex w-80' : 'flex w-full md:w-80'}`}>
        {/* Header */}
        <div className="px-4 pt-4 pb-3 border-b border-gray-100 shrink-0">
          <div className="flex items-center justify-between mb-3">
            <h1 className="font-bold text-gray-900">Chats</h1>
            <div className="flex gap-1">
              <button onClick={() => setView('templates')}
                className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                title="Gestionar plantillas">
                <LayoutTemplate size={17}/>
              </button>
              <button onClick={() => setNewConvModal(true)}
                className="p-1.5 text-white rounded-lg transition-colors"
                style={{ background: 'var(--primary)' }}
                title="Nueva conversación">
                <Plus size={17}/>
              </button>
            </div>
          </div>
          <div className="mb-3"><ChatTabs current="chats"/></div>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
            <input value={search} onChange={e => setSearch(e.target.value)}
              className="input pl-8 text-sm py-2" placeholder="Buscar conversación…"/>
          </div>
          <LinksStats/>
        </div>

        {/* Lista */}
        <div className="flex-1 overflow-y-auto">
          {isLoading && (
            <div className="px-4 py-6 space-y-3">
              {[1,2,3].map(i => <div key={i} className="h-14 bg-gray-100 rounded-xl animate-pulse"/>)}
            </div>
          )}
          {!isLoading && filtered.length === 0 && (
            <div className="text-center py-16 text-gray-400 px-4">
              <MessageSquare size={32} className="mx-auto mb-3 opacity-30"/>
              <p className="text-sm font-medium">Sin conversaciones</p>
              <p className="text-xs mt-1">Pulsa + para iniciar una nueva</p>
            </div>
          )}
          {filtered.map(c => (
            <button key={c.id} onClick={() => setActiveConv(c)}
              className={`w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50 transition-colors border-b border-gray-50 text-left ${activeConv?.id === c.id ? 'bg-[var(--primary-light)]' : ''}`}>
              <div className="relative">
                <Avatar name={displayName(c)} size={10}/>
                {c.ai_agent_enabled && !c.ai_autoreply_disabled && (
                  <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-purple-500 border-2 border-white flex items-center justify-center">
                    <Bot size={8} className="text-white"/>
                  </span>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-baseline">
                  <span className="font-semibold text-sm text-gray-900 truncate">
                    {displayName(c)}
                    {isWeb(c) && <span className="ml-1.5 align-middle text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-100 text-sky-700">Web</span>}
                  </span>
                  <span className="text-[10px] text-gray-400 shrink-0 ml-2">
                    {c.last_message_at ? new Date(c.last_message_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : ''}
                  </span>
                </div>
                <div className="flex justify-between items-center mt-0.5">
                  <span className="text-xs text-gray-400 truncate">{c.last_message ?? c.phone}</span>
                  {c.unread_count > 0 && (
                    <span className="ml-2 shrink-0 w-5 h-5 rounded-full text-white text-[10px] flex items-center justify-center font-bold"
                      style={{ background: 'var(--primary)' }}>
                      {c.unread_count > 9 ? '9+' : c.unread_count}
                    </span>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>

        {/* Webhook notice */}
        <div className="px-4 py-3 border-t border-gray-100 shrink-0">
          <div className="flex items-start gap-2 text-xs text-gray-400">
            <AlertCircle size={12} className="mt-0.5 shrink-0"/>
            <span>Para recibir mensajes configura el webhook en YCloud: <code className="bg-gray-100 px-1 rounded font-mono">/v1/whatsapp-inbox/webhook/incoming</code></span>
          </div>
        </div>
      </div>

      {/* ── Columna derecha: conversación activa ── */}
      <div className={`flex-1 min-w-0 h-full ${activeConv ? 'flex flex-col' : 'hidden md:flex items-center justify-center'}`}>
        {activeConv ? (
          <ConversationView
            conv={conversations.find(c => c.id === activeConv.id) ?? activeConv}
            onBack={() => setActiveConv(null)}
          />
        ) : (
          <div className="text-center text-gray-400">
            <MessageSquare size={48} className="mx-auto mb-4 opacity-20"/>
            <p className="font-medium">Selecciona una conversación</p>
            <p className="text-sm mt-1">o inicia una nueva con el botón +</p>
          </div>
        )}
      </div>

      {newConvModal && (
        <NewConversationModal
          onClose={() => setNewConvModal(false)}
          onCreate={conv => { setActiveConv(conv); qc.invalidateQueries({ queryKey: ['wa-conversations'] }); }}
        />
      )}
    </div>
  );
}
