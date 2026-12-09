import { useState } from 'react';
import CostLine from '@/pages/costs/CostLine';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api } from '@/lib/api';
import { ClientTickets } from './ClientTickets';
import { ClientCalls, ClientEmails, ClientMeetingReports, ClientNotes, ClientProjects, ClientTrainings } from './ClientExtras';
import ClientSummary from './ClientSummary';
import { formatDate, formatCurrency, statusBadgeClass, STATUS_LABELS } from '@/lib/utils';
import {
  ArrowLeft, Edit2, Globe, Phone, Mail, User, Receipt,
  FileText, StickyNote, Building2, X, Save, Loader2,
  CheckCircle2, Clock, CreditCard, Plus, Tag as TagIcon,
  MessageSquare, Bot, ArrowUpRight,
} from 'lucide-react';

/* ── Conversación de WhatsApp ────────────────────────────────── */
interface WaConversation {
  id: string; phone: string; last_message: string | null; last_message_at: string;
  unread_count: number; ai_agent_enabled: boolean; ai_autoreply_disabled: boolean; client_id: string | null;
}

function WhatsappCard({ clientId }: { clientId: string }) {
  const navigate = useNavigate();
  const { data: conversations = [] } = useQuery<WaConversation[]>({
    queryKey: ['wa-conversations'],
    queryFn: () => api.get('/whatsapp-inbox/conversations').then(r => r.data),
  });
  const convs = conversations.filter(c => c.client_id === clientId);

  return (
    <div className="card p-4">
      <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-2">WhatsApp</p>
      {convs.length === 0 && (
        <p className="text-xs text-gray-400">Sin conversaciones de WhatsApp vinculadas a este cliente.</p>
      )}
      <div className="space-y-2">
        {convs.map(c => (
          <button key={c.id} onClick={() => navigate(`/whatsapp?conv=${c.id}`)}
            className="w-full flex items-start gap-2.5 p-2.5 rounded-xl border border-gray-100 hover:border-gray-200 hover:bg-gray-50 text-left transition-colors">
            <div className="w-7 h-7 rounded-lg bg-green-50 flex items-center justify-center shrink-0 mt-0.5">
              <MessageSquare size={13} className="text-green-600"/>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-medium text-gray-900">{c.phone}</span>
                {c.ai_agent_enabled && !c.ai_autoreply_disabled && <Bot size={11} className="text-purple-500" title="Agente IA activo"/>}
                {c.unread_count > 0 && (
                  <span className="text-[10px] font-bold bg-[var(--primary)] text-white rounded-full px-1.5 py-0.5">{c.unread_count}</span>
                )}
              </div>
              {c.last_message && <p className="text-xs text-gray-500 truncate mt-0.5">{c.last_message}</p>}
              <p className="text-[10px] text-gray-400 mt-0.5">{formatDate(c.last_message_at)}</p>
            </div>
            <ArrowUpRight size={13} className="text-gray-300 shrink-0 mt-1"/>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ── Tags de contacto ───────────────────────────────────────── */
interface CrmTag { id: string; name: string; color: string; }

function TagsCard({ clientId }: { clientId: string }) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [newTagName, setNewTagName] = useState('');

  const { data: allTags = [] } = useQuery<CrmTag[]>({
    queryKey: ['crm-tags'],
    queryFn: () => api.get('/crm-tags').then(r => r.data),
  });

  const { data: clientTags = [] } = useQuery<CrmTag[]>({
    queryKey: ['client-tags', clientId],
    queryFn: () => api.get(`/crm-tags/clients/${clientId}`).then(r => r.data),
  });

  const setTags = useMutation({
    mutationFn: (tagIds: string[]) => api.put(`/crm-tags/clients/${clientId}`, { tag_ids: tagIds }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['client-tags', clientId] }),
  });

  const createTag = useMutation({
    mutationFn: (name: string) => api.post('/crm-tags', { name }).then(r => r.data as CrmTag),
    onSuccess: (tag) => {
      qc.invalidateQueries({ queryKey: ['crm-tags'] });
      setTags.mutate([...clientTags.map(t => t.id), tag.id]);
      setNewTagName('');
      setAdding(false);
    },
  });

  const toggleTag = (tagId: string) => {
    const ids = clientTags.some(t => t.id === tagId)
      ? clientTags.filter(t => t.id !== tagId).map(t => t.id)
      : [...clientTags.map(t => t.id), tagId];
    setTags.mutate(ids);
  };

  return (
    <div className="card p-4">
      <div className="flex items-center gap-2 mb-2">
        <TagIcon size={13} className="text-indigo-400"/>
        <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Tags</p>
      </div>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {clientTags.map(t => (
          <button key={t.id} onClick={() => toggleTag(t.id)}
            className="text-xs px-2 py-1 rounded-full text-white flex items-center gap-1"
            style={{ background: t.color }}>
            {t.name} <X size={10}/>
          </button>
        ))}
        {clientTags.length === 0 && <span className="text-xs text-gray-400">Sin tags aún</span>}
      </div>

      {!adding ? (
        <button onClick={() => setAdding(true)} className="text-xs text-gray-400 hover:text-gray-600 flex items-center gap-1">
          <Plus size={12}/> Añadir tag
        </button>
      ) : (
        <div className="space-y-2">
          {allTags.filter(t => !clientTags.some(ct => ct.id === t.id)).length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {allTags.filter(t => !clientTags.some(ct => ct.id === t.id)).map(t => (
                <button key={t.id} onClick={() => toggleTag(t.id)}
                  className="text-xs px-2 py-1 rounded-full border border-gray-200 text-gray-600 hover:border-gray-300">
                  {t.name}
                </button>
              ))}
            </div>
          )}
          <div className="flex gap-1.5">
            <input value={newTagName} onChange={e => setNewTagName(e.target.value)}
              className="input text-xs py-1.5" placeholder="Nueva tag…"
              onKeyDown={e => { if (e.key === 'Enter' && newTagName.trim()) createTag.mutate(newTagName.trim()); }}/>
            <button onClick={() => newTagName.trim() && createTag.mutate(newTagName.trim())}
              className="btn-ghost py-1 px-2 text-xs">Crear</button>
            <button onClick={() => setAdding(false)} className="btn-ghost py-1 px-2 text-xs">
              <X size={12}/>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Edit modal (todos los campos CRM) ─────────────────────── */
const schema = z.object({
  name:           z.string().min(1),
  email:          z.string().email(),
  phone_whatsapp: z.string().optional(),
  company:        z.string().optional(),
  nif_cif:        z.string().optional(),
  id_type:        z.string().optional(),
  address:        z.string().optional(),
  city:           z.string().optional(),
  postal_code:    z.string().optional(),
  country:        z.string().optional(),
  website:        z.string().optional(),
  contact_name:   z.string().optional(),
  contact_phone:  z.string().optional(),
  contact_email:  z.string().optional(),
  billing_name:   z.string().optional(),
  billing_email:  z.string().optional(),
  billing_phone:  z.string().optional(),
  notes:          z.string().optional(),
  from_systeme:   z.boolean().optional(),
});
type FormData = z.infer<typeof schema>;

function EditModal({ client, onClose }: { client: any; onClose: () => void }) {
  const qc = useQueryClient();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: client,
  });

  const save = useMutation({
    mutationFn: (data: FormData) => api.put(`/clients/${client.id}`, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['client', client.id] });
      qc.invalidateQueries({ queryKey: ['clients'] });
      onClose();
    },
  });

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        {/* Header fijo */}
        <div className="flex justify-between items-center px-6 py-4 border-b border-gray-100 shrink-0">
          <h2 className="font-bold text-gray-900 text-lg">Editar ficha del cliente</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100">
            <X size={20}/>
          </button>
        </div>

        {/* Contenido con scroll */}
        <div className="overflow-y-auto flex-1 px-6 py-5">
          <form id="edit-form" onSubmit={handleSubmit(d => save.mutate(d))} className="space-y-6">

            <section>
              <p className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: 'var(--primary)' }}>Datos de empresa</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="label">Nombre *</label>
                  <input {...register('name')} className="input"/>
                  {errors.name && <p className="text-red-500 text-xs mt-1">{errors.name.message}</p>}
                </div>
                <div>
                  <label className="label">Email *</label>
                  <input {...register('email')} type="email" className="input"/>
                  {errors.email && <p className="text-red-500 text-xs mt-1">{errors.email.message}</p>}
                </div>
                <div>
                  <label className="label">WhatsApp</label>
                  <input {...register('phone_whatsapp')} className="input" placeholder="+34600000000"/>
                </div>
                <div>
                  <label className="label">Empresa</label>
                  <input {...register('company')} className="input"/>
                </div>
                <div>
                  <label className="label">CIF/NIF</label>
                  <input {...register('nif_cif')} className="input"/>
                </div>
                <div>
                  <label className="label">Tipo de identificación</label>
                  <select {...register('id_type')} className="input" title="Solo para clientes sin NIF español">
                    <option value="">NIF español</option>
                    <option value="02">NIF-IVA de otro país de la UE</option>
                    <option value="03">Pasaporte</option>
                    <option value="04">Documento oficial de su país</option>
                    <option value="05">Certificado de residencia</option>
                    <option value="06">Otro documento</option>
                    <option value="07">No censado</option>
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="label">Web</label>
                  <input {...register('website')} className="input" placeholder="https://ejemplo.com"/>
                </div>
                <div className="col-span-2">
                  <label className="label">Dirección</label>
                  <input {...register('address')} className="input"/>
                </div>
                <div>
                  <label className="label">Ciudad</label>
                  <input {...register('city')} className="input"/>
                </div>
                <div>
                  <label className="label">Código postal</label>
                  <input {...register('postal_code')} className="input"/>
                </div>
              </div>
            </section>

            <section>
              <p className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: 'var(--primary)' }}>Responsable de proyecto</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="label">Nombre</label>
                  <input {...register('contact_name')} className="input" placeholder="Nombre y apellidos"/>
                </div>
                <div>
                  <label className="label">Email</label>
                  <input {...register('contact_email')} type="email" className="input"/>
                </div>
                <div>
                  <label className="label">Teléfono</label>
                  <input {...register('contact_phone')} className="input"/>
                </div>
              </div>
            </section>

            <section>
              <p className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: 'var(--primary)' }}>Responsable de facturación</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="label">Nombre</label>
                  <input {...register('billing_name')} className="input" placeholder="Nombre y apellidos"/>
                </div>
                <div>
                  <label className="label">Email</label>
                  <input {...register('billing_email')} type="email" className="input"/>
                </div>
                <div>
                  <label className="label">Teléfono</label>
                  <input {...register('billing_phone')} className="input"/>
                </div>
              </div>
            </section>

            <section>
              <p className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: 'var(--primary)' }}>Origen</p>
              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-gray-100 hover:border-gray-200 cursor-pointer transition-colors">
                <input type="checkbox" {...register('from_systeme')} className="w-4 h-4 accent-[var(--primary)]"/>
                <span className="text-sm font-medium text-gray-900">Este cliente viene de Systeme.io</span>
              </label>
            </section>

            <section>
              <p className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: 'var(--primary)' }}>Notas internas</p>
              <textarea {...register('notes')} rows={4} className="input resize-y w-full"
                placeholder="Información adicional, preferencias, comentarios…"/>
            </section>

            {save.isError && <p className="text-red-500 text-sm">Error al guardar.</p>}
          </form>
        </div>

        {/* Footer fijo */}
        <div className="flex justify-end gap-3 px-6 py-4 border-t border-gray-100 shrink-0">
          <button type="button" onClick={onClose} className="btn-ghost">Cancelar</button>
          <button form="edit-form" type="submit" disabled={isSubmitting || save.isPending} className="btn-primary">
            {save.isPending ? <><Loader2 size={14} className="animate-spin"/> Guardando…</> : <><Save size={14}/> Guardar</>}
          </button>
        </div>
      </div>
    </div>
  );
}

/** La web de un cliente como enlace: solo http(s). Lo demás (por ejemplo «javascript:…») se enseña como texto. */
function safeWeb(v?: string | null): string | undefined {
  const t = String(v ?? '').trim();
  if (/^https?:\/\//i.test(t)) return t;
  return /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/\S*)?$/i.test(t) ? `https://${t}` : undefined;
}

/* ── Info row ───────────────────────────────────────────────── */
function InfoRow({ icon: Icon, label, value, href }: { icon: any; label: string; value?: string | null; href?: string }) {
  if (!value) return null;
  return (
    <div className="flex items-center gap-3 py-2 border-b border-gray-50 last:border-0">
      <div className="w-6 h-6 rounded-md bg-gray-50 flex items-center justify-center shrink-0">
        <Icon size={11} className="text-gray-400"/>
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[10px] text-gray-400 uppercase tracking-wide">{label}</div>
        {href
          ? <a href={href} target="_blank" rel="noopener noreferrer"
              className="text-sm text-blue-600 hover:underline truncate block">{value}</a>
          : <div className="text-sm text-gray-800 truncate">{value}</div>
        }
      </div>
    </div>
  );
}

/* ── Contact card ───────────────────────────────────────────── */
function ContactCard({ title, name, email, phone }: { title: string; name?: string | null; email?: string | null; phone?: string | null }) {
  if (!name && !email && !phone) return null;
  return (
    <div className="card p-3 space-y-1">
      <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-2">{title}</p>
      {name  && <div className="flex items-center gap-2"><User size={12} className="text-gray-300 shrink-0"/><span className="text-sm font-medium text-gray-800">{name}</span></div>}
      {email && <a href={`mailto:${email}`} className="flex items-center gap-2 text-sm text-blue-600 hover:underline"><Mail size={12} className="text-gray-300 shrink-0"/>{email}</a>}
      {phone && <div className="flex items-center gap-2"><Phone size={12} className="text-gray-300 shrink-0"/><span className="text-sm text-gray-600">{phone}</span></div>}
    </div>
  );
}

/* ── Activity row ───────────────────────────────────────────── */
function ActivityRow({ item }: { item: any }) {
  const isQuote = item.type === 'quote';
  return (
    <div className="flex items-start gap-3 py-3 border-b border-gray-50 last:border-0">
      <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${isQuote ? 'bg-purple-50' : 'bg-blue-50'}`}>
        {isQuote
          ? <FileText size={13} className="text-purple-500"/>
          : <Receipt size={13} className="text-blue-500"/>
        }
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-semibold text-sm text-gray-900">{item.invoice_number}</span>
          <span className="text-xs text-gray-400">{isQuote ? 'Presupuesto' : 'Factura'}</span>
          <span className={statusBadgeClass(item.status)}>{STATUS_LABELS[item.status] ?? item.status}</span>
        </div>
        <div className="flex items-center gap-3 mt-1 flex-wrap">
          <span className="text-xs text-gray-400 flex items-center gap-1">
            <Clock size={10}/> {formatDate(item.created_at)}
          </span>
          {item.sent_at && (
            <span className="text-xs text-gray-400 flex items-center gap-1">
              <Mail size={10}/> Enviado {formatDate(item.sent_at)}
            </span>
          )}
          {item.accepted_at && (
            <span className="text-xs text-green-600 flex items-center gap-1">
              <CheckCircle2 size={10}/> Aceptado {formatDate(item.accepted_at)}
            </span>
          )}
          {item.paid_at && (
            <span className="text-xs text-green-600 flex items-center gap-1">
              <CreditCard size={10}/> Pagado {formatDate(item.paid_at)}
            </span>
          )}
        </div>
      </div>
      <div className="text-right shrink-0">
        <div className="font-bold text-sm" style={{ color: 'var(--primary)' }}>
          {formatCurrency(item.total ?? 0, item.currency ?? 'EUR')}
        </div>
      </div>
    </div>
  );
}

/* ── Main page ──────────────────────────────────────────────── */
export default function ClientDetailPage() {
  const { id }   = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);

  const { data: client, isLoading } = useQuery({
    queryKey: ['client', id],
    queryFn: () => api.get(`/clients/${id}`).then(r => r.data),
    enabled: !!id,
  });

  const { data: activityData } = useQuery({
    queryKey: ['client-activity', id],
    queryFn: () => api.get('/invoices', { params: { limit: 100, client_id: id } }).then(r => r.data),
    enabled: !!id,
  });

  if (isLoading) return (
    <div className="p-6 space-y-4 animate-pulse">
      <div className="h-6 bg-gray-100 rounded w-40"/>
      <div className="h-24 bg-gray-100 rounded"/>
      <div className="grid grid-cols-3 gap-3">
        {[1,2,3].map(i => <div key={i} className="h-20 bg-gray-100 rounded"/>)}
      </div>
    </div>
  );

  if (!client) return (
    <div className="p-6 text-center text-gray-400 py-24">
      Cliente no encontrado. <button onClick={() => navigate('/clients')} className="text-blue-500 underline">Volver</button>
    </div>
  );

  const activity: any[] = activityData?.data ?? [];
  const invoices  = activity.filter(a => a.type === 'invoice');
  const quotes    = activity.filter(a => a.type === 'quote');
  const allSorted = [...activity].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const totalCobrado = invoices.filter(i => i.status === 'paid').reduce((s: number, i: any) => s + (i.total ?? 0), 0);

  const initials = (client.name as string).split(' ').slice(0, 2).map((w: string) => w[0]).join('').toUpperCase();
  const hasContacts = client.contact_name || client.contact_email || client.billing_name || client.billing_email;

  return (
    <div className="p-6">
      {/* Breadcrumb */}
      <button onClick={() => navigate('/clients')} className="btn-ghost py-1.5 px-3 text-sm mb-5">
        <ArrowLeft size={14}/> Clientes
      </button>

      {/* Header del cliente */}
      <div className="card p-5 mb-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl flex items-center justify-center text-white font-bold text-lg shrink-0"
            style={{ background: 'var(--primary)' }}>
            {initials}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg font-bold text-gray-900 leading-tight">{client.name}</h1>
              {client.from_systeme && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-100">Systeme.io</span>
              )}
            </div>
            <div className="flex items-center gap-3 mt-0.5 flex-wrap">
              {client.company && <span className="text-sm text-gray-500">{client.company}</span>}
              {client.city    && <span className="text-xs text-gray-400">{client.city}{client.country ? `, ${client.country}` : ''}</span>}
              {client.email   && <a href={`mailto:${client.email}`} className="text-xs text-blue-500 hover:underline">{client.email}</a>}
            </div>
          </div>
        </div>
        <button onClick={() => setEditing(true)} className="btn-outline shrink-0 gap-2">
          <Edit2 size={14}/> Editar ficha
        </button>
      </div>

      <ClientSummary clientId={client.id}/>

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-3 mb-5">
        <div className="card p-4">
          <div className="flex items-center gap-2 mb-1">
            <Receipt size={14} className="text-blue-400"/>
            <span className="text-xs text-gray-400 font-medium">Facturas</span>
          </div>
          <div className="text-2xl font-bold text-gray-900">{invoices.length}</div>
          <div className="text-xs text-gray-400 mt-0.5">{invoices.filter(i => i.status === 'paid').length} pagadas</div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-2 mb-1">
            <FileText size={14} className="text-purple-400"/>
            <span className="text-xs text-gray-400 font-medium">Presupuestos</span>
          </div>
          <div className="text-2xl font-bold text-gray-900">{quotes.length}</div>
          <div className="text-xs text-gray-400 mt-0.5">{quotes.filter(q => q.status === 'accepted').length} aceptados</div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-2 mb-1">
            <CreditCard size={14} className="text-green-400"/>
            <span className="text-xs text-gray-400 font-medium">Total cobrado</span>
          </div>
          <div className="text-2xl font-bold text-gray-900">{formatCurrency(totalCobrado, 'EUR')}</div>
          <div className="text-xs text-gray-400 mt-0.5">de facturas pagadas</div>
        </div>
      </div>

      {/* Contenido: 2 columnas */}
      <div className="grid grid-cols-3 gap-5">

        {/* Columna izquierda: datos + contactos + notas */}
        <div className="space-y-4">

          {/* Datos principales */}
          <div className="card p-4">
            <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-2">Datos principales</p>
            <InfoRow icon={Mail}      label="Email"     value={client.email}         href={`mailto:${client.email}`}/>
            <InfoRow icon={Phone}     label="WhatsApp"  value={client.phone_whatsapp} href={client.phone_whatsapp ? `https://wa.me/${String(client.phone_whatsapp).replace(/\D/g,'')}` : undefined}/>
            <InfoRow icon={Globe}     label="Web"       value={client.website}        href={safeWeb(client.website)}/>
            <InfoRow icon={Building2} label="NIF/CIF"   value={client.nif_cif}/>
            {client.address && (
              <InfoRow icon={Building2} label="Dirección"
                value={[client.address, client.city, client.postal_code].filter(Boolean).join(', ')}/>
            )}
          </div>

          {/* WhatsApp */}
          <WhatsappCard clientId={client.id}/>

          {/* Tags */}
          <TagsCard clientId={client.id}/>

          {/* Contactos */}
          <ContactCard title="Resp. proyecto"
            name={client.contact_name} email={client.contact_email} phone={client.contact_phone}/>
          <ContactCard title="Resp. facturación"
            name={client.billing_name} email={client.billing_email} phone={client.billing_phone}/>

          {/* Notas */}
          {client.notes && (
            <div className="card p-4">
              <div className="flex items-center gap-2 mb-2">
                <StickyNote size={13} className="text-amber-400"/>
                <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Nota de la ficha</p>
              </div>
              <p className="text-sm text-gray-700 whitespace-pre-wrap leading-relaxed">{client.notes}</p>
            </div>
          )}

          {/* CTA si no hay datos de contacto */}
          {!hasContacts && !client.notes && (
            <button onClick={() => setEditing(true)}
              className="w-full card p-4 text-center text-sm text-gray-400 hover:text-gray-600 border-2 border-dashed border-gray-100 hover:border-gray-300 transition-colors rounded-xl flex items-center justify-center gap-2">
              <Plus size={14}/> Añadir contactos y notas
            </button>
          )}
        </div>

        {/* Columna derecha: actividad */}
        <div className="col-span-2 space-y-5">
          <ClientEmails clientId={client.id}/>
          <ClientCalls clientId={client.id}/>
          <ClientTrainings clientId={client.id}/>
          <ClientTickets clientId={client.id}/>
          <CostLine clientId={client.id} card/>
          <ClientProjects clientId={client.id}/>
          <ClientMeetingReports clientId={client.id}/>
          <ClientNotes client={client}/>
          <div className="card p-5">
            <h3 className="font-semibold text-gray-900 mb-4 flex items-center gap-2 text-sm">
              <Clock size={14} className="text-gray-400"/>
              Historial de actividad
              <span className="ml-auto text-xs text-gray-400 font-normal">{allSorted.length} registros</span>
            </h3>
            {allSorted.length === 0 ? (
              <div className="text-center py-12 text-gray-400">
                <Receipt size={32} className="mx-auto mb-3 opacity-30"/>
                <p className="text-sm">Sin actividad registrada</p>
                <p className="text-xs mt-1">Las facturas y presupuestos de este cliente aparecerán aquí</p>
              </div>
            ) : (
              allSorted.map(item => <ActivityRow key={item.id} item={item}/>)
            )}
          </div>
        </div>
      </div>

      {editing && <EditModal client={client} onClose={() => setEditing(false)}/>}
    </div>
  );
}
