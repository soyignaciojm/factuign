import { useState } from 'react';
import AiCreditCard from './AiCreditCard';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { api } from '@/lib/api';
import { applyTheme } from '@/components/layout/ThemeProvider';
import { CheckCircle, XCircle, Loader2, Save, Plus, Edit2, Trash2, Star, X, Copy, Check, Bot, ExternalLink, Building2, Printer, Plug, Link2, MessageCircle, CalendarDays, BookOpen, KeyRound, Sparkles, Search, UserPlus, FilePlus2, ClipboardList, Receipt, BarChart3, Mail, PenLine, Euro, RefreshCw, Lock, Briefcase, Megaphone, Eye, TrendingUp, Compass, ListOrdered, Pause, Users, UserMinus, SlidersHorizontal, ShieldCheck } from 'lucide-react';
import BusinessSection from './BusinessSection';
import AgentRulesSection from './AgentRulesSection';
import AgentProductsSection from './AgentProductsSection';
import PdfTemplateSection from './PdfTemplateSection';
import AiKnowledgeSection from './AiKnowledgeSection';
import AgentSettingsSection from './AgentSettingsSection';
import AgentLabSection from './AgentLab';
import AgendaSection from './AgendaSection';
import ApiKeysSection from './ApiKeysSection';
import WhatsappLinksSection from './WhatsappLinksSection';
import WebChatSection from './WebChatSection';
import VerifactuSection from './VerifactuSection';
import EmailInboxCard from './EmailInboxCard';

function Section({ title, desc, children }: any) {
  return (
    <div className="card p-6 space-y-4">
      <div className="border-b border-gray-100 pb-4">
        <h3 className="font-semibold text-gray-900">{title}</h3>
        {desc && <p className="text-sm text-gray-500 mt-0.5">{desc}</p>}
      </div>
      {children}
    </div>
  );
}
function StatusBadge({ ok, label }: any) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-1 rounded-full ${ok ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
      {ok ? <CheckCircle size={12}/> : <XCircle size={12}/>} {label}
    </span>
  );
}

// Campo inline para prefijo rectificativas (guarda en .env vía /admin/config/numbering)
function CreditNotePrefixField() {
  const [value, setValue] = useState('');
  const [saved, setSaved] = useState(false);

  useQuery({
    queryKey: ['sequences'],
    queryFn: () => api.get('/company/sequences').then(r => {
      setValue(r.data?.credit_note_prefix ?? 'R');
      return r.data;
    }),
  });

  const save = async () => {
    if (!value) return;
    await api.put('/admin/config/numbering', { credit_note_prefix: value });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="flex gap-2 items-center">
      <input
        value={value}
        onChange={e => setValue(e.target.value)}
        onBlur={save}
        className="input font-mono flex-1"
        placeholder="R"
        maxLength={5}
      />
      {saved && <span className="text-emerald-600 text-xs">✓</span>}
    </div>
  );
}

// ── Contadores de numeración ────────────────────────────────────
function SequenceEditor() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['sequences'],
    queryFn: () => api.get('/company/sequences').then(r => r.data),
  });

  const { register, handleSubmit, reset } = useForm<{ invoice_next: number; quote_next: number }>();

  const [synced, setSynced] = useState(false);
  if (data && !synced) {
    reset({ invoice_next: data.invoice_next, quote_next: data.quote_next });
    setSynced(true);
  }

  const save = useMutation({
    mutationFn: (d: { invoice_next: number; quote_next: number }) =>
      api.put('/company/sequences', { invoice_next: Number(d.invoice_next), quote_next: Number(d.quote_next) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['sequences'] }); setSynced(false); },
  });

  if (isLoading) return null;

  return (
    <div className="border border-dashed border-gray-200 rounded-xl p-4 bg-gray-50/50">
      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
        Contadores de numeración — año {data?.year}
      </p>
      <form onSubmit={handleSubmit(d => save.mutate(d))}>
        <div className="grid grid-cols-3 gap-4 mb-3">
          <div>
            <label className="label">Próxima factura nº</label>
            <input {...register('invoice_next', { valueAsNumber: true })} type="number" min={1} className="input font-mono"/>
            <p className="text-xs text-gray-400 mt-1">La siguiente factura</p>
          </div>
          <div>
            <label className="label">Próximo presupuesto nº</label>
            <input {...register('quote_next', { valueAsNumber: true })} type="number" min={1} className="input font-mono"/>
            <p className="text-xs text-gray-400 mt-1">El siguiente presupuesto</p>
          </div>
          <div>
            <label className="label">Próxima rectificativa nº</label>
            <div className="input font-mono bg-gray-50 text-gray-500 select-none">
              {data?.credit_note_next ?? 1}
            </div>
            <p className="text-xs text-gray-400 mt-1">Calculado automáticamente</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button type="submit" disabled={save.isPending} className="btn-ghost text-sm py-1.5 px-3">
            {save.isPending ? <Loader2 size={13} className="animate-spin"/> : <Save size={13}/>} Actualizar contadores
          </button>
          {save.isSuccess && <span className="text-emerald-600 text-xs">✓ Actualizado</span>}
        </div>
      </form>
    </div>
  );
}

// ── Empresa ────────────────────────────────────────────────────
const COMPANY_FIELDS = ['name', 'nif_cif', 'country', 'email', 'phone', 'currency', 'business_address', 'invoice_prefix', 'quote_prefix', 'tax_rate', 'payment_terms', 'primary_color', 'secondary_color', 'logo_url', 'footer_text'];
function CompanyForm({ tenant }: { tenant: any }) {
  const qc = useQueryClient();
  const { register, handleSubmit, watch } = useForm({ defaultValues: tenant });
  const primary = watch('primary_color'); const secondary = watch('secondary_color');
  const save = useMutation({
    // Solo los campos de este formulario: la ficha de la empresa trae además ajustes de otras pantallas
    // (agente, calendario, Veri*factu…) que el servidor rechaza aquí, y con ellos no se guardaba nada.
    mutationFn: (d: any) => api.put('/company', Object.fromEntries(COMPANY_FIELDS.filter(k => d[k] !== undefined && d[k] !== null).map(k => [k, d[k]]))),
    onSuccess: () => {
      for (const k of ['tenant-config', 'company', 'verifactu-status']) qc.invalidateQueries({ queryKey: [k] });
      if (primary && secondary) applyTheme(primary, secondary);
    },
  });
  return (
    <Section title="Datos de la empresa" desc="Información que aparece en facturas y PDFs.">
      <form onSubmit={handleSubmit(d => save.mutate(d))} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div className="col-span-2"><label className="label">Nombre *</label><input {...register('name')} className="input"/></div>
          <div><label className="label">CIF/NIF</label><input {...register('nif_cif')} className="input"/></div>
          <div><label className="label">País</label><input {...register('country')} className="input uppercase" maxLength={2} placeholder="ES" title="Dos letras: ES, PT, FR, US…"/></div>
          <div><label className="label">Email</label><input {...register('email')} type="email" className="input"/></div>
          <div><label className="label">Teléfono</label><input {...register('phone')} className="input"/></div>
          <div><label className="label">Moneda</label>
            <select {...register('currency')} className="input">
              {['EUR','USD','GBP','MXN','COP','ARS','CLP','PEN','BRL','DOP'].map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="col-span-2"><label className="label">Dirección fiscal</label><input {...register('business_address')} className="input"/></div>
          <div><label className="label">Prefijo facturas</label><input {...register('invoice_prefix')} className="input" placeholder="FAC"/></div>
          <div><label className="label">Prefijo presupuestos</label><input {...register('quote_prefix')} className="input" placeholder="PRE"/></div>
          <div><label className="label">Prefijo rectificativas</label><CreditNotePrefixField /></div>
        </div>
        <SequenceEditor />
        <div className="grid grid-cols-2 gap-4">
          <div><label className="label">IVA (%)</label><input {...register('tax_rate')} type="number" className="input" placeholder="21"/></div>
          <div><label className="label">Días de pago</label><input {...register('payment_terms')} type="number" className="input" placeholder="30"/></div>
        </div>
        <div className="border-t border-gray-100 pt-4">
          <p className="text-sm font-semibold text-gray-700 mb-3">Identidad visual</p>
          <div className="grid grid-cols-2 gap-4">
            <div><label className="label">Color primario</label><div className="flex gap-2"><input type="color" {...register('primary_color')} className="w-10 h-10 rounded border cursor-pointer"/><input {...register('primary_color')} className="input flex-1 font-mono text-sm"/></div></div>
            <div><label className="label">Color secundario</label><div className="flex gap-2"><input type="color" {...register('secondary_color')} className="w-10 h-10 rounded border cursor-pointer"/><input {...register('secondary_color')} className="input flex-1 font-mono text-sm"/></div></div>
          </div>
        </div>
        <div><label className="label">Logo URL</label><input {...register('logo_url')} className="input" placeholder="https://…"/></div>
        <div><label className="label">Pie de factura</label><textarea {...register('footer_text')} className="input resize-none" rows={2}/></div>
        <div className="flex items-center gap-3">
          <button type="submit" disabled={save.isPending} className="btn-primary">
            {save.isPending ? <Loader2 size={15} className="animate-spin"/> : <Save size={15}/>} Guardar
          </button>
          {save.isSuccess && <span className="text-emerald-600 text-sm">✓ Guardado correctamente</span>}
          {save.isError && <span className="text-red-600 text-sm" role="alert">{(() => { const m = (save.error as any)?.response?.data?.message; return Array.isArray(m) ? m.join(' ') : (m ?? 'No se ha podido guardar.'); })()}</span>}
        </div>
      </form>
    </Section>
  );
}

function CompanySection() {
  const { data: tenant, isLoading } = useQuery({ queryKey: ['tenant-config'], queryFn: () => api.get('/company').then(r => r.data) });
  if (isLoading) return <Section title="Datos de la empresa"><div className="text-sm text-gray-400">Cargando...</div></Section>;
  // key={tenant?.id} forces form re-mount when data loads, ensuring all fields are populated
  return <CompanyForm key={tenant?.id ?? 'loading'} tenant={tenant ?? {}} />;
}

// ── Plantillas ─────────────────────────────────────────────────
function TemplateModal({ template, onClose }: any) {
  const qc = useQueryClient();
  const { data: vars } = useQuery({ queryKey: ['template-vars'], queryFn: () => api.get('/templates/variables').then(r => r.data) });
  const { data: ycloud } = useQuery({ queryKey: ['ycloud-templates'], queryFn: () => api.get('/templates/ycloud').then(r => r.data).catch(() => []) });
  const { register, handleSubmit } = useForm({ defaultValues: template ?? { type: 'invoice', is_default: false } });
  const save = useMutation({
    mutationFn: (d: any) => template ? api.put(`/templates/${template.id}`, d) : api.post('/templates', d),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['templates'] }); onClose(); },
  });
  return (
    <div className="fixed inset-0 bg-black/50 flex items-start justify-center z-50 p-4 overflow-y-auto">
      <div className="card p-6 w-full max-w-2xl my-4">
        <div className="flex justify-between items-center mb-4">
          <h2 className="font-bold text-gray-900">{template ? 'Editar plantilla' : 'Nueva plantilla'}</h2>
          <button onClick={onClose}><X size={20} className="text-gray-400"/></button>
        </div>
        <form onSubmit={handleSubmit(d => save.mutate(d))} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div><label className="label">Nombre *</label><input {...register('name')} className="input" required/></div>
            <div><label className="label">Tipo *</label><select {...register('type')} className="input"><option value="invoice">Factura</option><option value="quote">Presupuesto</option></select></div>
          </div>
          <div>
            <label className="label">Plantilla WhatsApp (YCloud)</label>
            <select {...register('ycloud_name')} className="input">
              <option value="">Sin plantilla WhatsApp</option>
              {(ycloud ?? []).map((t: any) => <option key={t.name} value={t.name}>{t.name} ({t.language})</option>)}
            </select>
          </div>
          <div>
            <label className="label">Contenido HTML</label>
            <textarea {...register('html_content')} rows={10} className="input resize-y font-mono text-xs" placeholder="<html>…</html>"/>
            {vars?.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {vars.map((v: any) => (
                  <code key={v.key} className="text-xs bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded cursor-pointer hover:bg-gray-200"
                    title={v.label}>{v.key}</code>
                ))}
              </div>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" {...register('is_default')} className="rounded"/> Usar como plantilla por defecto para este tipo
          </label>
          {save.isError && <p className="text-red-500 text-sm">Error al guardar.</p>}
          <div className="flex justify-end gap-3">
            <button type="button" onClick={onClose} className="btn-ghost">Cancelar</button>
            <button type="submit" disabled={save.isPending} className="btn-primary">{save.isPending ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function TemplatesSection() {
  const qc = useQueryClient();
  const [modal, setModal] = useState<any>({ open: false });
  const { data } = useQuery({ queryKey: ['templates'], queryFn: () => api.get('/templates?limit=50').then(r => r.data?.data ?? []) });
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/templates/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['templates'] }) });
  const templates = data ?? [];
  return (
    <Section title="Plantillas" desc="Plantillas HTML para facturas y presupuestos. Las variables {{…}} se reemplazan automáticamente al generar el PDF.">
      <div className="flex justify-end mb-2">
        <button onClick={() => setModal({ open: true })} className="btn-primary text-sm"><Plus size={15}/> Nueva plantilla</button>
      </div>
      <div className="space-y-2">
        {templates.length === 0 ? (
          <p className="text-sm text-gray-400 text-center py-6">Sin plantillas — el sistema usa el diseño por defecto.</p>
        ) : templates.map((t: any) => (
          <div key={t.id} className="flex items-center gap-3 p-3 border border-gray-100 rounded-lg hover:bg-gray-50">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-medium text-sm text-gray-900">{t.name}</span>
                {t.is_default && <Star size={13} className="text-yellow-400 fill-yellow-400"/>}
                <span className="text-xs text-gray-400 bg-gray-100 px-2 py-0.5 rounded">{t.type === 'invoice' ? 'Factura' : 'Presupuesto'}</span>
                {t.ycloud_name && <span className="text-xs text-blue-600 bg-blue-50 px-2 py-0.5 rounded">WhatsApp: {t.ycloud_name}</span>}
              </div>
              <div className="text-xs text-gray-400 mt-0.5">v{t.version} · {t.is_active ? 'Activa' : 'Inactiva'}</div>
            </div>
            <button onClick={() => setModal({ open: true, template: t })} className="p-1.5 text-gray-400 hover:text-blue-500 hover:bg-blue-50 rounded"><Edit2 size={14}/></button>
            <button onClick={() => confirm('¿Eliminar?') && del.mutate(t.id)} className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded"><Trash2 size={14}/></button>
          </div>
        ))}
      </div>
      {modal.open && <TemplateModal template={modal.template} onClose={() => setModal({ open: false })}/>}
    </Section>
  );
}

// ── Informe de ejemplo para la IA ──────────────────────────────
function ReportExampleConfig() {
  const [content, setContent] = useState('');
  const [ok, setOk] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useQuery({
    queryKey: ['report-example'],
    queryFn: () => api.get('/admin/config/report-example').then(r => {
      if (!loaded) { setContent(r.data?.content ?? ''); setLoaded(true); }
      return r.data;
    }),
  });

  const save = useMutation({
    mutationFn: () => api.put('/admin/config/report-example', { content }),
    onSuccess: () => { setOk(true); setTimeout(() => setOk(false), 3000); },
  });

  return (
    <div className="mt-4 pt-4 border-t border-gray-100 space-y-3">
      <div>
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Informe de ejemplo</p>
        <p className="text-xs text-gray-400 mb-3">
          Pega aquí el texto de un informe real que hayas creado. La IA lo usará como referencia de estructura,
          tono y formato al generar nuevos informes. Cuanto más detallado, mejor.
        </p>
        <textarea
          value={content}
          onChange={e => setContent(e.target.value)}
          rows={8}
          className="input resize-y text-xs font-mono"
          placeholder={'Pega aquí el contenido de un informe de ejemplo...\n\nEjemplo:\nRESUMEN EJECUTIVO\nEl proyecto consiste en...\n\nALCANCE\n- Fase 1: ...\n- Fase 2: ...\n\nDESGLOSE DE HORAS\n...'}
        />
        <p className="text-xs text-gray-400 mt-1">Se usarán los primeros 4.000 caracteres como referencia.</p>
      </div>
      <div className="flex items-center gap-3">
        <button onClick={() => save.mutate()} disabled={save.isPending}
          className="btn-primary text-xs py-1.5 px-3">
          {save.isPending ? <Loader2 size={13} className="animate-spin"/> : <Save size={13}/>} Guardar ejemplo
        </button>
        {content && (
          <button onClick={() => { setContent(''); save.mutate(); }}
            className="btn-ghost text-xs py-1.5 px-3 text-red-500">
            Borrar
          </button>
        )}
        {ok && <span className="text-emerald-600 text-xs">✓ Guardado</span>}
      </div>
    </div>
  );
}

// ── Configuración de prompt IA ─────────────────────────────────
function AIPromptConfig() {
  const { register, handleSubmit, reset } = useForm<{ role: string; instructions: string }>();
  const [ok, setOk] = useState(false);

  useQuery({
    queryKey: ['ai-prompt-config'],
    queryFn: () => api.get('/admin/config/ai-prompt').then(r => {
      reset(r.data);
      return r.data;
    }),
  });

  const save = useMutation({
    mutationFn: (d: { role: string; instructions: string }) => api.put('/admin/config/ai-prompt', d),
    onSuccess: () => { setOk(true); setTimeout(() => setOk(false), 3000); },
  });

  return (
    <div className="mt-4 pt-4 border-t border-gray-100 space-y-3">
      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Personalización del asistente IA</p>
      <form onSubmit={handleSubmit(d => save.mutate(d))} className="space-y-3">
        <div>
          <label className="label">Sector / Rol del asistente</label>
          <input
            {...register('role')}
            className="input"
            placeholder="un experto en proyectos de desarrollo de software, arquitectura, consultoría…"
          />
          <p className="text-xs text-gray-400 mt-1">
            El asistente se presentará como <em>"Eres [tu texto]"</em>. Adapta el rol a tu sector.
          </p>
        </div>
        <div>
          <label className="label">Instrucciones adicionales para el informe</label>
          <textarea
            {...register('instructions')}
            rows={4}
            className="input resize-none text-sm"
            placeholder={`Ejemplos:\n• Usa terminología técnica de ingeniería civil.\n• Desglosa siempre las fases en: planificación, ejecución y entrega.\n• El resumen ejecutivo debe destacar el ROI estimado para el cliente.`}
          />
          <p className="text-xs text-gray-400 mt-1">
            Guía al modelo sobre estructura, terminología, tono o qué destacar en cada sección del informe.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button type="submit" disabled={save.isPending} className="btn-primary text-xs py-1.5 px-3">
            {save.isPending ? <Loader2 size={13} className="animate-spin"/> : <Save size={13}/>} Guardar prompt
          </button>
          {ok && <span className="text-emerald-600 text-xs">✓ Guardado</span>}
        </div>
      </form>
    </div>
  );
}

// ── Guía de configuración YCloud (WhatsApp) ─────────────────────
function YCloudSetupGuide() {
  const [open, setOpen] = useState(false);
  const statusUrl = `${window.location.origin.replace(/^http:/, 'https:')}/v1/whatsapp-inbox/webhook/status`;
  const incomingUrl = `${window.location.origin.replace(/^http:/, 'https:')}/v1/whatsapp-inbox/webhook/incoming`;

  const steps = [
    { n: 1, text: <>Crea una cuenta en <strong>ycloud.com</strong> y añade tu número de WhatsApp Business (verificación por SMS/llamada).</> },
    { n: 2, text: <>En el dashboard de YCloud, ve a <strong>API &amp; Webhooks → API Keys</strong> y genera una <strong>API Key</strong>.</> },
    { n: 3, text: <>Pega esa API Key abajo en <strong>"API Key"</strong> y el número verificado (formato <code className="bg-gray-100 px-1 rounded font-mono text-xs">+34600000000</code>) en <strong>"Número WhatsApp"</strong>, y guarda.</> },
    { n: 4, text: <>En YCloud, ve a <strong>WhatsApp → Message Templates</strong> y crea las plantillas que quieras usar (factura, presupuesto, recordatorio…). <strong>Importante:</strong> el idioma debe ser <code className="bg-gray-100 px-1 rounded font-mono text-xs">es_ES</code>, no <code className="bg-gray-100 px-1 rounded font-mono text-xs">es</code> — si no, YCloud las rechaza o falla el envío.</> },
    { n: 5, text: <>Espera a que Meta apruebe cada plantilla (puede tardar minutos u horas). Una vez aprobadas aparecerán en el selector <strong>"Plantilla WhatsApp (YCloud)"</strong> al editar una plantilla en la pestaña "Plantillas".</> },
    { n: 6, text: <>(Opcional pero recomendado) En YCloud, ve a <strong>API &amp; Webhooks → Webhooks</strong> y configura las URLs de estado y mensajes entrantes de abajo, para recibir confirmaciones de entrega y respuestas del cliente.</> },
    { n: 7, text: <>Pulsa <strong>"Probar conexión"</strong> abajo para verificar que la API Key es válida y ver cuántas plantillas aprobadas tienes.</> },
  ];

  return (
    <div className="mb-1">
      <button type="button" onClick={() => setOpen(o => !o)}
        className="text-xs font-medium text-blue-600 hover:text-blue-700 flex items-center gap-1">
        {open ? '▾' : '▸'} {open ? 'Ocultar pasos de configuración' : '¿Cómo configuro YCloud?'}
      </button>
      {open && (
        <div className="mt-3 mb-4 p-4 rounded-lg bg-blue-50/50 border border-blue-100 space-y-4">
          <ol className="space-y-2.5">
            {steps.map(({ n, text }) => (
              <li key={n} className="flex gap-2.5 text-xs text-gray-700 items-start">
                <span className="w-4.5 h-4.5 min-w-[18px] h-[18px] rounded-full bg-blue-500 text-white text-[10px] font-bold flex items-center justify-center mt-0.5">{n}</span>
                <div className="pt-0.5 leading-relaxed">{text}</div>
              </li>
            ))}
          </ol>
          <div className="space-y-2 pt-2 border-t border-blue-100">
            <div>
              <p className="text-xs font-semibold text-gray-500 mb-1">Webhook de estado (delivered/read/failed)</p>
              <div className="flex items-center gap-2">
                <div className="flex-1 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-gray-700 break-all select-all">{statusUrl}</div>
                <CopyButton text={statusUrl}/>
              </div>
            </div>
            <div>
              <p className="text-xs font-semibold text-gray-500 mb-1">Webhook de mensajes entrantes</p>
              <div className="flex items-center gap-2">
                <div className="flex-1 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-gray-700 break-all select-all">{incomingUrl}</div>
                <CopyButton text={incomingUrl}/>
              </div>
            </div>
          </div>
          <p className="text-xs text-gray-500 flex items-center gap-1.5">
            <ExternalLink size={12}/> Panel de YCloud: <a href="https://www.ycloud.com/console/" target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">ycloud.com/console</a>
          </p>
        </div>
      )}
    </div>
  );
}

// ── Integraciones (compacta) ────────────────────────────────────
function IntegrationsSection() {
  const [tests, setTests] = useState<Record<string,any>>({});
  const [testing, setTesting] = useState<Record<string,boolean>>({});
  const [saved, setSaved] = useState<Record<string,boolean>>({});
  const [saving, setSaving] = useState<Record<string,boolean>>({});
  const { data: status } = useQuery({ queryKey: ['integrations-status'], queryFn: () => api.get('/admin/config/status').then(r => r.data) });
  const testConn = async (key: string, ep: string, body?: any) => {
    setTesting(t => ({ ...t, [key]: true }));
    try {
      const r = await api.post(ep, body ?? {});
      setTests(t => ({ ...t, [key]: r.data }));
    } catch (e: any) {
      setTests(t => ({ ...t, [key]: { ok: false, error: e?.response?.data?.message ?? 'Error de conexión' } }));
    } finally {
      setTesting(t => ({ ...t, [key]: false }));
    }
  };
  const saveSection = async (ep: string, data: any, key: string) => {
    await api.post(ep, data); setSaved(s => ({ ...s, [key]: true }));
    setTimeout(() => setSaved(s => ({ ...s, [key]: false })), 3000);
  };

  function Card({ title, configured, preview, testKey, testEp, children }: any) {
    return (
      <div className="border border-gray-100 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div><p className="font-semibold text-sm text-gray-900">{title}</p>{preview && <p className="text-xs text-gray-400 font-mono mt-0.5">{preview}</p>}</div>
          <StatusBadge ok={configured} label={configured ? 'Configurado' : 'Sin configurar'}/>
        </div>
        {children}
        {testKey && (
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => testConn(testKey, testEp)} disabled={testing[testKey]} className="btn-ghost text-xs py-1.5 px-3">
              {testing[testKey] ? <Loader2 size={12} className="animate-spin"/> : 'Probar conexión'}
            </button>
            {tests[testKey] && <StatusBadge ok={tests[testKey].ok} label={tests[testKey].ok ? `Conectado ✓${tests[testKey].templates !== undefined ? ` (${tests[testKey].templates} plantillas)` : ''}` : tests[testKey].error ?? 'Error'}/>}
          </div>
        )}
      </div>
    );
  }

  const stripeF = useForm(); const yF = useForm(); const sysF = useForm();
  const smtpF  = useForm(); const oaiF  = useForm();

  // Pre-rellenar formularios con los valores no sensibles cuando carga el status
  const [prefilled, setPrefilled] = useState(false);
  if (status && !prefilled) {
    stripeF.reset({ publishable_key: status.stripe?.publishable_key ?? '' });
    yF.reset({ phone_number_id: status.ycloud?.phone_number ?? '' });
    sysF.reset({ lead_tag: status.systeme_io?.lead_tag ?? '' });
    smtpF.reset({
      host: status.smtp?.host ?? '',
      port: status.smtp?.port ?? '587',
      user: status.smtp?.user ?? '',
      from: status.smtp?.from ?? '',
    });
    setPrefilled(true);
  }
  return (
    <Section title="Integraciones" desc="Credenciales de servicios externos. Los cambios se aplican sin reiniciar.">
      <div className="space-y-4">
        <AiCreditCard claude={status?.claude} google={status?.google_ai} onSaved={() => qc.invalidateQueries({ queryKey: ['integrations-status'] })}/>
        <Card title="Stripe" configured={status?.stripe?.configured} preview={status?.stripe?.key_preview} testKey="stripe" testEp="/admin/config/test/stripe">
          <form onSubmit={stripeF.handleSubmit(d => saveSection('/admin/config/stripe', d, 'stripe'))} className="space-y-2">
            <div><label className="label">Secret Key</label><input {...stripeF.register('secret_key')} type="password" className="input" placeholder="sk_live_…"/></div>
            <div><label className="label">Publishable Key</label><input {...stripeF.register('publishable_key')} className="input" placeholder="pk_live_…"/></div>
            <div><label className="label">Webhook Secret</label><input {...stripeF.register('webhook_secret')} type="password" className="input" placeholder="whsec_…"/></div>
            <div className="flex gap-2"><button type="submit" className="btn-primary text-xs py-1.5 px-3"><Save size={13}/> Guardar</button>{saved.stripe && <span className="text-emerald-600 text-xs self-center">✓</span>}</div>
          </form>
        </Card>
        <Card title="YCloud (WhatsApp)" configured={status?.ycloud?.configured} preview={status?.ycloud?.key_preview} testKey="ycloud" testEp="/admin/config/test/ycloud">
          <YCloudSetupGuide />
          <p className="text-xs mb-2"><a href="https://www.ycloud.com/console/#/app/billing/buyCredits" target="_blank" rel="noreferrer" className="font-semibold hover:underline inline-flex items-center gap-1" style={{ color: 'var(--primary)' }}><ExternalLink size={12}/> Añadir crédito en YCloud</a></p>
          <form onSubmit={yF.handleSubmit(d => saveSection('/admin/config/ycloud', d, 'ycloud'))} className="space-y-2">
            <div><label className="label">API Key</label><input {...yF.register('api_key')} type="password" className="input"/></div>
            <div><label className="label">Número WhatsApp</label><input {...yF.register('phone_number_id')} className="input" placeholder="+34600000000"/></div>
            <div className="flex gap-2"><button type="submit" className="btn-primary text-xs py-1.5 px-3"><Save size={13}/> Guardar</button>{saved.ycloud && <span className="text-emerald-600 text-xs self-center">✓</span>}</div>
          </form>
        </Card>
        <Card title="Systeme.io (MCP)" configured={status?.systeme_io?.configured} preview={status?.systeme_io?.key_preview} testKey="systeme" testEp="/admin/config/test/systeme">
          <p className="text-xs text-gray-500">
            Conexión por MCP con tu cuenta de Systeme.io. Cada lead que capta el agente de WhatsApp se da de alta allí como contacto.
            Crea la clave en Systeme.io → Ajustes → MCP &amp; API keys → MCP keys.
          </p>
          <form onSubmit={sysF.handleSubmit(d => saveSection('/admin/config/systeme', d, 'systeme'))} className="space-y-2">
            <div><label className="label">MCP key</label><input {...sysF.register('mcp_key')} type="password" className="input" placeholder={status?.systeme_io?.configured ? 'Guardada — escribe para cambiarla' : ''} autoComplete="off"/></div>
            <div><label className="label">Etiqueta para los leads</label><input {...sysF.register('lead_tag')} className="input" placeholder="Lead WhatsApp"/></div>
            <p className="text-xs text-gray-400">Si la etiqueta no existe en Systeme.io, se crea sola. Úsala para lanzar tus campañas o automatizaciones.</p>
            <div className="flex gap-2"><button type="submit" className="btn-primary text-xs py-1.5 px-3"><Save size={13}/> Guardar</button>{saved.systeme && <span className="text-emerald-600 text-xs self-center">✓</span>}</div>
          </form>
        </Card>
        <EmailInboxCard/>
        <Card title="SMTP (Email)" configured={status?.smtp?.configured} preview={status?.smtp?.host}>
          <form className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label">Host</label><input {...smtpF.register('host')} className="input" placeholder="smtp.hostinger.com"/></div>
              <div><label className="label">Puerto</label><input {...smtpF.register('port')} type="number" className="input" placeholder="465"/></div>
              <div><label className="label">Usuario</label><input {...smtpF.register('user')} className="input"/></div>
              <div><label className="label">Contraseña</label><input {...smtpF.register('pass')} type="password" className="input"/></div>
              <div className="col-span-2"><label className="label">Remitente</label><input {...smtpF.register('from')} className="input" placeholder="Empresa <hola@tuempresa.com>"/></div>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" disabled={testing.smtp || saving.smtp}
                onClick={async () => {
                  const vals = smtpF.getValues();
                  setSaving(s => ({ ...s, smtp: true }));
                  try {
                    await api.post('/admin/config/smtp', vals);
                    setSaved(s => ({ ...s, smtp: true }));
                    setTimeout(() => setSaved(s => ({ ...s, smtp: false })), 3000);
                    await testConn('smtp', '/admin/config/test/smtp', vals);
                  } catch (e: any) {
                    setTests(t => ({ ...t, smtp: { ok: false, error: e?.response?.data?.message ?? e?.message ?? 'Error al guardar' } }));
                  } finally {
                    setSaving(s => ({ ...s, smtp: false }));
                  }
                }}
                className="btn-primary text-xs py-1.5 px-3">
                {(testing.smtp || saving.smtp) ? <Loader2 size={12} className="animate-spin"/> : <><Save size={13}/> Guardar y probar</>}
              </button>
              {saved.smtp && <span className="text-emerald-600 text-xs">✓ Guardado</span>}
              {tests.smtp && <StatusBadge ok={tests.smtp.ok} label={tests.smtp.ok ? 'Conectado ✓' : tests.smtp.error ?? 'Error'}/>}
            </div>
          </form>
        </Card>
        <Card title="OpenAI (ChatGPT): clave" configured={status?.openai?.configured} preview={status?.openai?.key_preview} testKey="openai" testEp="/admin/config/test/openai">
          <form onSubmit={oaiF.handleSubmit(d => saveSection('/admin/config/openai', d, 'openai'))} className="space-y-2">
            <div><label className="label">API Key</label><input {...oaiF.register('api_key')} type="password" className="input" placeholder="sk-…"/></div>
            <p className="text-xs text-gray-400">{status?.claude?.configured ? 'Ahora contesta Claude. Esta clave queda de reserva y sigue haciendo falta para pasar a texto las notas de voz y para buscar por significado en la base de conocimiento.' : 'Es la que usan el agente de WhatsApp y del chat de la web, los informes, los audios y los borradores de correo. El saldo y el crédito están arriba del todo.'}</p>
            <div className="flex gap-2"><button type="submit" className="btn-primary text-xs py-1.5 px-3"><Save size={13}/> Guardar</button>{saved.openai && <span className="text-emerald-600 text-xs self-center">✓</span>}</div>
          </form>
          <AIPromptConfig />
          <ReportExampleConfig />
        </Card>
      </div>
    </Section>
  );
}



/* ── MCP / Claude Section ──────────────────────────────────── */
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };
  return (
    <button onClick={copy}
      className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-gray-200 hover:border-gray-300 hover:bg-gray-50 transition-colors shrink-0"
      title="Copiar">
      {copied ? <Check size={12} className="text-green-500"/> : <Copy size={12} className="text-gray-400"/>}
      {copied ? 'Copiado' : 'Copiar'}
    </button>
  );
}

const TOOLS = [
  { name: 'buscar_clientes',     icon: Search, desc: 'Busca clientes por nombre o email' },
  { name: 'crear_cliente',       icon: UserPlus, desc: 'Da de alta un cliente, detecta duplicados' },
  { name: 'crear_presupuesto',   icon: FilePlus2, desc: 'Crea presupuesto con líneas e IVA automático' },
  { name: 'listar_presupuestos', icon: ClipboardList, desc: 'Lista presupuestos filtrando por estado/cliente' },
  { name: 'listar_facturas',     icon: Receipt, desc: 'Lista facturas filtrando por estado/cliente' },
  { name: 'analizar_proyecto',   icon: Bot, desc: 'Genera informe ejecutivo IA desde un briefing' },
  { name: 'listar_informes',     icon: BarChart3, desc: 'Lista informes generados con enlace directo' },
  { name: 'guia_crear_campana',  icon: Compass, desc: 'Paso a paso para montar una campaña de WhatsApp contigo' },
  { name: 'crear_campana',       icon: Megaphone, desc: 'Crea una campaña en borrador; la activas tú en Campañas' },
  { name: 'listar_campanas',     icon: ClipboardList, desc: 'Lista las campañas con su estado y avance' },
  { name: 'ver_campana',         icon: Eye, desc: 'Mensajes, disparadores y avisos de una campaña' },
  { name: 'resultados_campana',  icon: TrendingUp, desc: 'Conversión, coste y recomendaciones de una campaña' },
  { name: 'guardar_mensajes_campana', icon: ListOrdered, desc: 'Cambia la secuencia de mensajes de una campaña' },
  { name: 'pausar_campana',      icon: Pause, desc: 'Pausa una campaña en marcha' },
  { name: 'personas_campana',    icon: Users, desc: 'Personas de una campaña y por qué mensaje van' },
  { name: 'anadir_persona_campana', icon: UserPlus, desc: 'Mete a una persona en una campaña en marcha' },
  { name: 'sacar_persona_campana', icon: UserMinus, desc: 'Saca a una persona de una campaña' },
  { name: 'guia_configurar_agente', icon: Compass, desc: 'Método para configurar el agente de WhatsApp' },
  { name: 'ver_agente',          icon: Bot, desc: 'Configuración actual del agente y sus documentos' },
  { name: 'configurar_agente',   icon: SlidersHorizontal, desc: 'Guarda instrucciones, objetivos y opciones del agente' },
  { name: 'guardar_documento_conocimiento', icon: BookOpen, desc: 'Crea o actualiza un documento que consulta el agente' },
  { name: 'borrar_documento_conocimiento', icon: Trash2, desc: 'Borra un documento de la base de conocimiento' },
];

const EXAMPLES = [
  {
    label: 'Alta de cliente + presupuesto',
    prompt: '"Crea el cliente Ana García con email ana@empresa.com, empresa ACME SL, y hazle un presupuesto por 1 página web a 1.500€ más IVA del 21%."',
    tools: ['crear_cliente', 'crear_presupuesto'],
    result: 'Cliente dado de alta y presupuesto PRE-2025-XXXX creado en borrador.',
  },
  {
    label: 'Informe IA completo desde briefing',
    prompt: '"El cliente Pedro López (pedro@clinica.com) necesita una app de gestión de citas para su clínica dental con recordatorios SMS y panel de administración. Mi tarifa es 80€/hora. Genera el informe."',
    tools: ['crear_cliente', 'analizar_proyecto'],
    result: 'Cliente creado · Informe IA generado con fases, costes y resumen ejecutivo · Enlace para editar y descargar PDF.',
  },
  {
    label: 'Consulta de estado de facturas',
    prompt: '"¿Cuántas facturas tengo pendientes de cobro y de qué clientes?"',
    tools: ['listar_facturas'],
    result: 'Lista de facturas con estado "sent" u "overdue" con nombre del cliente e importe.',
  },
  {
    label: 'Flujo completo tras reunión',
    prompt: '"Acabo de reunirme con Sofía Ruiz de sofiaru@gmail.com. Me pide una tienda online con integración de pago, gestión de stock y panel admin. Presupuesto por fases, tarifa 70€/h. Crea el cliente, genera el informe y el presupuesto."',
    tools: ['crear_cliente', 'analizar_proyecto', 'crear_presupuesto'],
    result: 'Flujo completo: cliente → informe IA → presupuesto listo para enviar.',
  },
  {
    label: 'Configurar el agente de WhatsApp',
    prompt: '"Quiero configurar el agente de WhatsApp. Te adjunto un documento con lo que hacemos y cómo atendemos."',
    tools: ['guia_configurar_agente', 'ver_agente', 'configurar_agente', 'guardar_documento_conocimiento'],
    result: 'Claude pregunta solo lo que falte, te enseña las instrucciones y las guarda cuando las apruebas.',
  },
  {
    label: 'Montar una campaña de WhatsApp',
    prompt: '"Ayúdame a montar una campaña para llenar el curso de enero."',
    tools: ['guia_crear_campana', 'crear_campana'],
    result: 'Campaña creada en borrador con sus mensajes. La revisas y la activas tú en Chats → Campañas.',
  },
];

function McpSection() {
  const [mcpTab, setMcpTab] = useState<'connect' | 'use'>('connect');

  const { data } = useQuery({
    queryKey: ['mcp-config'],
    queryFn: () => api.get('/mcp/config').then(r => r.data).catch(() => null),
  });

  const sseUrl = data?.sse_url ?? '— cargando… —';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center gap-4 p-5 rounded-xl border border-purple-100 bg-gradient-to-r from-purple-50 to-indigo-50">
        <div className="w-11 h-11 rounded-xl bg-white shadow-sm flex items-center justify-center shrink-0 " style={{ color: 'var(--primary)' }}><Bot size={22} aria-hidden="true"/></div>
        <div className="flex-1">
          <h3 className="font-bold text-gray-900">Claude + OneWay via MCP</h3>
          <p className="text-sm text-gray-500 mt-0.5">
            Habla con Claude en lenguaje natural para crear clientes, presupuestos e informes IA directamente en tu cuenta.
          </p>
        </div>
        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-green-50 border border-green-200">
          <div className="w-1.5 h-1.5 rounded-full bg-green-500"/>
          <span className="text-xs font-medium text-green-700">Activo</span>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex gap-1 p-1 bg-gray-100 rounded-xl w-fit">
        {(['connect', 'use'] as const).map(t => (
          <button key={t} onClick={() => setMcpTab(t)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${mcpTab === t ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}>
            {t === 'connect' ? 'Conectar' : 'Cómo usar'}
          </button>
        ))}
      </div>

      {/* ── TAB: CONECTAR ── */}
      {mcpTab === 'connect' && (
        <div className="space-y-5">
          {/* URL */}
          <Section title="URL del servidor MCP" desc="Cópiala y pégala en Claude › Configuración › Conectores">
            <div className="flex items-center gap-2">
              <div className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5 font-mono text-xs text-gray-700 break-all select-all">
                {sseUrl}
              </div>
              <CopyButton text={sseUrl}/>
            </div>
            <p className="text-xs text-amber-600 mt-2 flex items-center gap-1.5">
              <Lock size={12} className="inline -mt-0.5 mr-1" aria-hidden="true"/>La clave secreta está incluida en la URL. No la compartas con nadie.
            </p>
          </Section>

          <Section title="Otros programas (n8n y similares)" desc="Para los que no admiten una dirección con la clave dentro: la dirección va por un lado y la clave por otro.">
            <div className="space-y-3">
              <div>
                <p className="label">Dirección del servidor</p>
                <div className="flex items-center gap-2">
                  <div className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5 font-mono text-xs text-gray-700 break-all select-all">{data?.http_url ?? '— cargando… —'}</div>
                  <CopyButton text={data?.http_url ?? ''}/>
                </div>
              </div>
              <div>
                <p className="label">Clave (en el programa suele llamarse «Bearer token» o «API key»)</p>
                <div className="flex items-center gap-2">
                  <div className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5 font-mono text-xs text-gray-700 break-all select-all">{data?.api_key ? '•'.repeat(24) : '— cargando… —'}</div>
                  <CopyButton text={data?.api_key ?? ''}/>
                </div>
              </div>
              <p className="text-xs text-gray-500">Si el programa pide el tipo de conexión, elige «HTTP» (o «Streamable HTTP»). Si solo admite «SSE», usa <span className="font-mono">{data?.sse_plain_url ?? ''}</span> con la misma clave.</p>
            </div>
          </Section>

          {/* Pasos */}
          <Section title="Pasos para conectar" desc="Solo hay que hacerlo una vez">
            <ol className="space-y-3">
              {[
                { n: 1, text: <>Abre Claude (app Mac o web) → <strong>Configuración</strong> → <strong>Conectores</strong> → pulsa el <strong>+</strong></> },
                { n: 2, text: <>En <strong>"Nombre"</strong> escribe <code className="bg-gray-100 px-1.5 py-0.5 rounded font-mono text-xs">OneWay</code></> },
                { n: 3, text: <>En <strong>"URL del servidor MCP remoto"</strong> pega la URL de arriba</> },
                { n: 4, text: <>Deja los campos OAuth vacíos y pulsa <strong>"Añadir"</strong></> },
                { n: 5, text: <>El conector aparecerá como <strong className="text-green-600">Conectado</strong> — listo para usar</> },
              ].map(({ n, text }) => (
                <li key={n} className="flex gap-3 text-sm text-gray-700 items-start">
                  <span className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 mt-0.5"
                    style={{ background: 'var(--primary)' }}>{n}</span>
                  <div className="pt-0.5">{text}</div>
                </li>
              ))}
            </ol>
          </Section>

          {/* Herramientas */}
          <Section title={`${TOOLS.length} herramientas disponibles`} desc="Capacidades que Claude tendrá con tu OneWay">
            <div className="grid grid-cols-2 gap-2">
              {TOOLS.map(t => (
                <div key={t.name} className="flex items-start gap-2.5 p-3 rounded-lg bg-gray-50 border border-gray-100 hover:border-gray-200 transition-colors">
                  <t.icon size={16} className="shrink-0 mt-0.5" style={{ color: 'var(--primary)' }} aria-hidden="true"/>
                  <div>
                    <div className="font-mono text-xs font-semibold text-gray-800">{t.name}</div>
                    <div className="text-xs text-gray-500 mt-0.5">{t.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </Section>
        </div>
      )}

      {/* ── TAB: CÓMO USAR ── */}
      {mcpTab === 'use' && (
        <div className="space-y-5">
          <Section title="Ejemplos de uso" desc="Copia cualquiera de estos mensajes en Claude y observa cómo actúa">
            <div className="space-y-4">
              {EXAMPLES.map((ex, i) => (
                <div key={i} className="rounded-xl border border-gray-200 overflow-hidden">
                  {/* Header del ejemplo */}
                  <div className="flex items-center justify-between px-4 py-2.5 bg-gray-50 border-b border-gray-100">
                    <span className="text-xs font-semibold text-gray-700">{ex.label}</span>
                    <div className="flex gap-1">
                      {ex.tools.map(t => (
                        <span key={t} className="text-xs px-2 py-0.5 rounded-full bg-white border border-gray-200 font-mono text-gray-500">{t}</span>
                      ))}
                    </div>
                  </div>
                  {/* Prompt */}
                  <div className="px-4 py-3 bg-gray-900 relative group">
                    <p className="font-mono text-xs text-green-400 leading-relaxed">{ex.prompt}</p>
                    <CopyButton text={ex.prompt.replace(/^"|"$/g, '')}/>
                  </div>
                  {/* Resultado esperado */}
                  <div className="px-4 py-2.5 flex items-start gap-2">
                    <CheckCircle size={13} className="text-green-500 mt-0.5 shrink-0"/>
                    <p className="text-xs text-gray-600">{ex.result}</p>
                  </div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Consejos" desc="Para sacar el máximo partido">
            <ul className="space-y-2.5 text-sm text-gray-700">
              {[
                { icon: Mail, tip: 'Proporciona siempre el email del cliente — es el identificador único para evitar duplicados.' },
                { icon: PenLine, tip: 'Para informes IA, cuanto más detallado sea el briefing (funcionalidades, plazos, tecnologías), mejor será el análisis generado.' },
                { icon: Euro, tip: 'Indica tu tarifa por hora al pedir informes para que el presupuesto económico sea exacto.' },
                { icon: Link2, tip: 'Los presupuestos e informes se crean en borrador. Entra en OneWay para revisarlos y enviarlos al cliente.' },
                { icon: RefreshCw, tip: 'Puedes encadenar acciones en un solo mensaje: "crea el cliente, genera el informe y el presupuesto".' },
              ].map((c, i) => (
                <li key={i} className="flex gap-2.5 items-start">
                  <c.icon size={16} className="shrink-0 mt-0.5" style={{ color: 'var(--primary)' }} aria-hidden="true"/>
                  <span>{c.tip}</span>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      )}
    </div>
  );
}

const TABS = [
  { key: 'company', label: 'Empresa', Icon: Building2 },
  { key: 'business', label: 'Negocio y agente', Icon: Briefcase },
  { key: 'pdf', label: 'Plantilla PDF', Icon: Printer },
  { key: 'verifactu', label: 'Veri*factu', Icon: ShieldCheck },
  { key: 'integrations', label: 'Integraciones', Icon: Plug },
  { key: 'agent', label: 'Agente IA WhatsApp', Icon: Bot },
  { key: 'wa-links', label: 'Enlaces de WhatsApp', Icon: Link2 },
  { key: 'webchat', label: 'Chat de la web', Icon: MessageCircle },
  { key: 'agenda', label: 'Agenda', Icon: CalendarDays },
  { key: 'ai-knowledge', label: 'Base de conocimiento IA', Icon: BookOpen },
  { key: 'api-keys', label: 'API Keys', Icon: KeyRound },
  { key: 'mcp', label: 'Claude MCP', Icon: Sparkles },
];

export default function SettingsPage() {
  const [tab, setTab] = useState(() => { const q = new URLSearchParams(window.location.search).get('tab'); return TABS.some(x => x.key === q) ? q! : 'company'; });
  return (
    <div className="flex h-full">
      <aside className="subnav w-56 flex-shrink-0 p-3 overflow-y-auto" aria-label="Apartados de configuración">
        <p className="subnav-title">Configuración</p>
        <nav className="space-y-0.5">
          {TABS.map(t => (
            <button key={t.key} type="button" onClick={() => setTab(t.key)} aria-current={tab === t.key ? 'page' : undefined}
              className={`w-full text-left cursor-pointer border-none ${tab === t.key ? 'sidebar-link-active' : 'sidebar-link bg-transparent'}`}>
              <t.Icon size={17} className="shrink-0" aria-hidden="true"/>
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
      </aside>
      <main className="flex-1 overflow-y-auto p-6 space-y-5">
        {tab === 'company'      && <CompanySection/>}
        {tab === 'business'     && <BusinessSection/>}
        {tab === 'pdf'          && <PdfTemplateSection />}
        {tab === 'verifactu'    && <VerifactuSection/>}
        {tab === 'integrations' && <IntegrationsSection/>}
        {tab === 'agent'        && <><AgentSettingsSection/><AgentLabSection/><AgentProductsSection/><AgentRulesSection/></>}
        {tab === 'wa-links'     && <WhatsappLinksSection/>}
        {tab === 'webchat'      && <WebChatSection/>}
        {tab === 'agenda'       && <AgendaSection/>}
        {tab === 'ai-knowledge' && <AiKnowledgeSection/>}
        {tab === 'api-keys'     && <ApiKeysSection/>}
        {tab === 'mcp'          && <McpSection/>}
      </main>
    </div>
  );
}
