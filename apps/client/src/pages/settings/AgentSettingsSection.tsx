import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import AgentSetup, { setupStatusQuery } from './AgentSetup';
import {
  Loader2, Save, Bot, Copy, Check, X, Sparkles, Settings2,
  Filter, ShoppingCart, CalendarClock, Repeat, ChevronRight, ChevronLeft,
  Plus, Trash2, RefreshCw,
} from 'lucide-react';

interface FollowupStep { delay_hours: number; template_name: string; }
interface AgentSettings {
  ai_agent_custom_prompt: string | null;
  ai_agent_use_name: boolean;
  ai_agent_use_billing_status: boolean;
  ai_agent_use_knowledge_base: boolean;
  ai_agent_max_replies: number;
  ai_agent_objectives: string[];
  ai_agent_business_type: string | null;
  ai_agent_setup_completed: boolean;
  ai_agent_capture_fields: string[];
  agent_followup_enabled: boolean;
  agent_followup_steps: FollowupStep[];
}

/* ── Objetivos del agente ────────────────────────────────────── */
const OBJECTIVES = [
  { id: 'qualify',   label: 'Calificar leads', icon: Filter,       desc: 'Entiende qué necesita el cliente y capta su contacto si encaja.' },
  { id: 'sell',      label: 'Vender',          icon: ShoppingCart, desc: 'Guía hacia la contratación y comparte presupuesto/enlace de pago.' },
  { id: 'book',      label: 'Reservar citas',  icon: CalendarClock,desc: 'Agenda citas automáticamente (requiere conectar Google Calendar).' },
  { id: 'follow_up', label: 'Seguimiento',     icon: Repeat,       desc: 'Capta contactos para reactivarlos luego con mensajes de seguimiento.' },
] as const;

/* ── Tipos de negocio (sugieren una plantilla de prompt) ─────── */
const BUSINESS_TYPES: { id: string; label: string; template: string | null }[] = [
  { id: 'Consultoría / Servicios', label: 'Consultoría / Servicios', template: 'closer' },
  { id: 'Clínica / Estética',      label: 'Clínica / Estética',      template: 'reservas' },
  { id: 'Inmobiliaria',            label: 'Inmobiliaria',            template: 'inmobiliaria' },
  { id: 'Otro',                    label: 'Otro',                    template: null },
];

const CAPTURE_FIELDS = [
  { id: 'name', label: 'Nombre' },
  { id: 'email', label: 'Email' },
  { id: 'subject', label: 'Asunto / interés' },
  { id: 'company', label: 'Empresa' },
];

/* ── Plantillas de prompt por tipo de negocio ────────────────── */
interface PromptTemplate { id: string; name: string; desc: string; text: string; }

const PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    id: 'closer',
    name: 'Agente Closer / Consultor',
    desc: 'Cualifica leads de servicios de consultoría y agenda llamadas de descubrimiento.',
    text: `Actúas como agente comercial (closer) de [NOMBRE DE LA EMPRESA], una consultora especializada en [DESCRIBE TUS SERVICIOS, ej: transformación digital para pymes].
Tu objetivo NO es cerrar la venta por chat, sino cualificar al lead y conseguir que agende una llamada de descubrimiento.

- Precio orientativo de nuestros servicios: [RANGO DE PRECIOS ORIENTATIVO]. Si preguntan precio exacto, explica que depende del alcance del proyecto y ofrece la llamada.
- Antes de ofrecer la llamada, intenta averiguar con 1-2 preguntas: qué problema quiere resolver y en qué plazos.
- Si el lead parece cualificado (tiene un problema real y presupuesto razonable), ofrece agendar la llamada aquí: [ENLACE DE CALENDLY/CALENDARIO O TELÉFONO DE CONTACTO].
- Casos de éxito / referencias que puedes mencionar si preguntan: [1-2 EJEMPLOS BREVES, opcional].
- Nunca prometas resultados garantizados, descuentos, ni cierres el precio final por chat.
- Tono cercano y consultivo, nunca agresivo ni de "vendedor típico".`,
  },
  {
    id: 'reservas',
    name: 'Agente Reservas — Clínicas / Centros de estética',
    desc: 'Gestiona citas, informa de tratamientos y precios orientativos.',
    text: `Actúas como recepcionista virtual de [NOMBRE DE LA CLÍNICA/CENTRO], especializado en [TIPO DE CENTRO, ej: medicina estética / fisioterapia / clínica dental].

- Tratamientos/servicios que ofrecemos: [LISTA DE TRATAMIENTOS PRINCIPALES].
- Horario de atención: [HORARIO, ej: L-V 9:00-20:00, Sáb 10:00-14:00].
- Dirección/ubicación: [DIRECCIÓN O ZONA].
- Si el cliente quiere reservar cita: pide nombre completo, tratamiento de interés y día/franja horaria preferida. Indica que el equipo confirmará la cita por este mismo WhatsApp.
- Precio orientativo de [TRATAMIENTO MÁS CONSULTADO]: [PRECIO] (aclara siempre que el precio final se confirma en la valoración presencial).
- NUNCA des consejos médicos, diagnósticos ni recomendaciones de tratamiento — eso lo hace el profesional en consulta. Si preguntan algo médico/clínico, responde exactamente "[[HANDOFF]]".
- Tono cercano, cálido y profesional.`,
  },
  {
    id: 'inmobiliaria',
    name: 'Agente Inmobiliario',
    desc: 'Cualifica interesados en propiedades y agenda visitas.',
    text: `Actúas como asesor comercial de [NOMBRE DE LA INMOBILIARIA], especializada en [VENTA/ALQUILER] de [TIPO DE PROPIEDADES, ej: pisos, chalets, locales comerciales].

- Zonas donde operamos: [ZONAS/BARRIOS/CIUDADES].
- Rango de precios orientativo por zona: [RANGO DE PRECIOS O €/m²] (aclara que cada inmueble se valora individualmente).
- Si preguntan por una propiedad concreta: pide referencia o dirección aproximada, presupuesto disponible, y si es para vivienda habitual o inversión.
- Si quieren agendar una visita: pide día/franja horaria preferida y un teléfono/nombre de contacto para confirmar.
- Financiación: si preguntan por hipoteca, indica que [COLABORAMOS CON X ENTIDAD / EL CLIENTE DEBE GESTIONARLA POR SU CUENTA — completa según aplique].
- NUNCA cierres una operación de compraventa/alquiler por chat, ni des cifras de tasación cerradas ni compromisos de precio final.
- Si el cliente pide hablar con un agente humano, responde exactamente "[[HANDOFF]]".`,
  },
];

function TemplateModal({ template, onClose, onUse }: { template: PromptTemplate; onClose: () => void; onUse: (text: string) => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col">
        <div className="flex justify-between items-center px-5 py-4 border-b border-gray-100 shrink-0">
          <h3 className="font-bold text-gray-900">{template.name}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={18}/></button>
        </div>
        <div className="p-5 overflow-y-auto">
          <p className="text-xs text-gray-500 mb-3">Rellena los datos entre <code className="bg-gray-100 px-1 rounded">[corchetes]</code> con la información real de tu negocio antes de guardar.</p>
          <pre className="text-xs whitespace-pre-wrap bg-gray-50 border border-gray-100 rounded-xl p-3 font-sans text-gray-700">{template.text}</pre>
        </div>
        <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100 shrink-0">
          <button onClick={() => { navigator.clipboard.writeText(template.text); setCopied(true); }} className="btn-ghost text-sm">
            {copied ? <Check size={13} className="text-green-500"/> : <Copy size={13}/>} {copied ? 'Copiado' : 'Copiar texto'}
          </button>
          <button onClick={() => onUse(template.text)} className="btn-primary text-sm"><Sparkles size={13}/> Usar esta plantilla</button>
        </div>
      </div>
    </div>
  );
}

function Toggle({ checked, onChange, label, desc, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; desc: string; disabled?: boolean }) {
  return (
    <label className={`flex items-start gap-3 p-3 rounded-xl border border-gray-100 transition-colors ${disabled ? 'opacity-50' : 'hover:border-gray-200 cursor-pointer'}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[var(--primary)]"/>
      <div>
        <div className="text-sm font-medium text-gray-900">{label}</div>
        <div className="text-xs text-gray-500 mt-0.5">{desc}</div>
      </div>
    </label>
  );
}

/* ── Editor de prompt reutilizado por wizard y panel ─────────── */
function PromptEditor({ form, setForm }: { form: AgentSettings; setForm: (f: AgentSettings) => void }) {
  const [previewTemplate, setPreviewTemplate] = useState<PromptTemplate | null>(null);
  return (
    <>
      <div>
        <label className="label">Plantillas de prompt por tipo de negocio</label>
        <p className="text-xs text-gray-400 mb-2">Elige un punto de partida y complétalo con los datos de tu negocio; puedes editarlo libremente después.</p>
        <div className="grid sm:grid-cols-3 gap-2">
          {PROMPT_TEMPLATES.map(t => (
            <button key={t.id} onClick={() => setPreviewTemplate(t)}
              className="text-left p-3 rounded-xl border border-gray-100 hover:border-[var(--primary)] hover:bg-[var(--primary-light)] transition-colors">
              <div className="text-sm font-medium text-gray-900">{t.name}</div>
              <div className="text-xs text-gray-500 mt-1">{t.desc}</div>
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="label">Prompt del negocio</label>
        <textarea
          className="input w-full text-sm" rows={6}
          placeholder="Ej: Nuestro horario de atención es de 9 a 18h. Si preguntan por precios de X servicio, indica que van desde 500€. Nunca prometas plazos de entrega concretos."
          value={form.ai_agent_custom_prompt ?? ''}
          onChange={e => setForm({ ...form, ai_agent_custom_prompt: e.target.value })}
        />
        <p className="text-xs text-gray-400 mt-1">Instrucciones que se añaden siempre al prompt del agente, además de su objetivo y las reglas fijas (idioma, brevedad, privacidad).</p>
      </div>
      {previewTemplate && (
        <TemplateModal
          template={previewTemplate}
          onClose={() => setPreviewTemplate(null)}
          onUse={(text) => {
            if (!form.ai_agent_custom_prompt || confirm('Esto reemplazará el prompt actual. ¿Continuar?')) {
              setForm({ ...form, ai_agent_custom_prompt: text });
            }
            setPreviewTemplate(null);
          }}
        />
      )}
    </>
  );
}

/* ── Wizard de instalación ───────────────────────────────────── */
function SetupWizard({ form, setForm, onFinish, saving, onAssistant }: {
  form: AgentSettings; setForm: (f: AgentSettings) => void; onFinish: () => void; saving: boolean; onAssistant?: () => void;
}) {
  const [step, setStep] = useState(0);
  const steps = ['Tu negocio', 'Objetivo', 'Datos a captar', 'Prompt', 'Extras'];

  const toggleField = (id: string) => {
    const has = form.ai_agent_capture_fields.includes(id);
    setForm({ ...form, ai_agent_capture_fields: has ? form.ai_agent_capture_fields.filter(f => f !== id) : [...form.ai_agent_capture_fields, id] });
  };

  const toggleObjective = (id: string) => {
    const has = form.ai_agent_objectives.includes(id);
    setForm({ ...form, ai_agent_objectives: has ? form.ai_agent_objectives.filter(o => o !== id) : [...form.ai_agent_objectives, id] });
  };

  const pickBusiness = (b: typeof BUSINESS_TYPES[number]) => {
    const tpl = b.template ? PROMPT_TEMPLATES.find(t => t.id === b.template) : null;
    setForm({
      ...form,
      ai_agent_business_type: b.id,
      // sugiere la plantilla de prompt si el campo está vacío
      ai_agent_custom_prompt: !form.ai_agent_custom_prompt && tpl ? tpl.text : form.ai_agent_custom_prompt,
    });
  };

  return (
    <div className="card p-6 space-y-5">
      <div className="border-b border-gray-100 pb-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-purple-50 flex items-center justify-center shrink-0"><Bot size={16} className="text-purple-600"/></div>
        <div className="flex-1">
          <h3 className="font-semibold text-gray-900">Configurar tu agente IA</h3>
          <p className="text-sm text-gray-500 mt-0.5">Paso {step + 1} de {steps.length} — {steps[step]}</p>
        </div>
        {onAssistant && <button type="button" onClick={onAssistant} className="btn-ghost text-sm"><Sparkles size={13}/> Que me pregunte el asistente</button>}
      </div>

      {/* Barra de pasos */}
      <div className="flex gap-1.5">
        {steps.map((_, i) => (
          <div key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-[var(--primary)]' : 'bg-gray-100'}`}/>
        ))}
      </div>

      {/* Paso 0 — Tipo de negocio */}
      {step === 0 && (
        <div>
          <p className="text-sm text-gray-600 mb-3">¿A qué se dedica tu negocio? Usaremos esto para sugerirte un punto de partida.</p>
          <div className="grid sm:grid-cols-2 gap-2">
            {BUSINESS_TYPES.map(b => (
              <button key={b.id} onClick={() => pickBusiness(b)}
                className={`text-left p-3 rounded-xl border transition-colors ${form.ai_agent_business_type === b.id ? 'border-[var(--primary)] bg-[var(--primary-light)]' : 'border-gray-100 hover:border-gray-200'}`}>
                <div className="text-sm font-medium text-gray-900">{b.label}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Paso 1 — Objetivo (multi-selección) */}
      {step === 1 && (
        <div>
          <p className="text-sm text-gray-600 mb-3">¿Qué debe hacer el agente al hablar con tus clientes? Puedes elegir varios.</p>
          <div className="grid sm:grid-cols-2 gap-2">
            {OBJECTIVES.map(o => {
              const Icon = o.icon;
              const active = form.ai_agent_objectives.includes(o.id);
              return (
                <button key={o.id} onClick={() => toggleObjective(o.id)}
                  className={`text-left p-3 rounded-xl border transition-colors ${active ? 'border-[var(--primary)] bg-[var(--primary-light)]' : 'border-gray-100 hover:border-gray-200'}`}>
                  <div className="flex items-center gap-2 mb-1">
                    {active ? <Check size={15} className="text-[var(--primary)]"/> : <Icon size={15} className="text-gray-400"/>}
                    <span className="text-sm font-medium text-gray-900">{o.label}</span>
                  </div>
                  <div className="text-xs text-gray-500">{o.desc}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Paso 2 — Datos a captar */}
      {step === 2 && (
        <div>
          <p className="text-sm text-gray-600 mb-3">¿Qué datos debe intentar obtener el agente de cada cliente potencial? (el teléfono ya lo tiene siempre)</p>
          <div className="flex flex-wrap gap-2">
            {CAPTURE_FIELDS.map(f => {
              const active = form.ai_agent_capture_fields.includes(f.id);
              return (
                <button key={f.id} onClick={() => toggleField(f.id)}
                  className={`text-sm px-3 py-1.5 rounded-full border ${active ? 'border-[var(--primary)] bg-[var(--primary-light)] text-[var(--primary)]' : 'border-gray-200 text-gray-600'}`}>
                  {active && <Check size={12} className="inline mr-1"/>}{f.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Paso 3 — Prompt */}
      {step === 3 && <div className="space-y-4"><PromptEditor form={form} setForm={setForm}/></div>}

      {/* Paso 4 — Extras */}
      {step === 4 && (
        <div className="space-y-2">
          <p className="text-sm text-gray-600 mb-1">Capacidades avanzadas (podrás activarlas cuando estén disponibles en tu instancia):</p>
          <Toggle checked={false} disabled onChange={() => {}} label="Reservar citas (Google Calendar) — próximamente" desc="El agente agenda citas, envía confirmación y recordatorios. Se habilita al conectar Google Calendar."/>
          <Toggle checked={false} disabled onChange={() => {}} label="Seguimiento automático — próximamente" desc="Reactiva leads fríos con plantillas de WhatsApp en secuencia."/>
        </div>
      )}

      {/* Navegación */}
      <div className="flex justify-between items-center pt-2 border-t border-gray-100">
        <button onClick={() => setStep(s => Math.max(0, s - 1))} disabled={step === 0}
          className="btn-ghost text-sm disabled:opacity-30"><ChevronLeft size={14}/> Atrás</button>
        {step < steps.length - 1 ? (
          <button onClick={() => setStep(s => s + 1)} className="btn-primary text-sm">Siguiente <ChevronRight size={14}/></button>
        ) : (
          <button onClick={onFinish} disabled={saving} className="btn-primary text-sm disabled:opacity-40">
            {saving ? <Loader2 size={13} className="animate-spin"/> : <Check size={14}/>} Finalizar y activar
          </button>
        )}
      </div>
    </div>
  );
}

/* ── Panel de seguimiento automático ─────────────────────────── */
interface TemplateStatus { name: string; label: string; status: string; }

function FollowupPanel({ form, setForm }: { form: AgentSettings; setForm: (f: AgentSettings) => void }) {
  const qc = useQueryClient();
  const { data: templates = [] } = useQuery<TemplateStatus[]>({
    queryKey: ['followup-templates'],
    queryFn: () => api.get('/agent-followups/templates-status').then(r => r.data),
  });
  const seed = useMutation({
    mutationFn: () => api.post('/agent-followups/seed-templates').then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['followup-templates'] }),
  });

  const steps = form.agent_followup_steps ?? [];
  const setSteps = (s: FollowupStep[]) => setForm({ ...form, agent_followup_steps: s });
  const approved = templates.filter(t => t.status === 'APPROVED');
  const anyCreated = templates.some(t => t.status !== 'NOT_CREATED');

  const badge = (status: string) => {
    const map: Record<string, string> = {
      APPROVED: 'bg-emerald-50 text-emerald-700', PENDING: 'bg-amber-50 text-amber-700',
      REJECTED: 'bg-red-50 text-red-600', NOT_CREATED: 'bg-gray-100 text-gray-400',
    };
    const label: Record<string, string> = { APPROVED: 'Aprobada', PENDING: 'Pendiente', REJECTED: 'Rechazada', NOT_CREATED: 'Sin crear' };
    return <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${map[status] ?? 'bg-gray-100 text-gray-400'}`}>{label[status] ?? status}</span>;
  };

  return (
    <div className="rounded-xl border border-gray-100 p-4 space-y-3">
      <Toggle
        checked={form.agent_followup_enabled}
        onChange={v => setForm({ ...form, agent_followup_enabled: v })}
        label="Seguimiento automático de leads"
        desc="Si un lead captado no responde, el agente le envía plantillas de recordatorio escalonadas. Se cancelan en cuanto responde."
      />

      {form.agent_followup_enabled && (
        <>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-medium text-gray-600">Plantillas de WhatsApp (requieren aprobación)</span>
              <button onClick={() => seed.mutate()} disabled={seed.isPending} className="btn-ghost text-xs">
                {seed.isPending ? <Loader2 size={12} className="animate-spin"/> : <RefreshCw size={12}/>} {anyCreated ? 'Recrear' : 'Crear plantillas'}
              </button>
            </div>
            <div className="space-y-1">
              {templates.map(t => (
                <div key={t.name} className="flex items-center justify-between text-xs p-2 rounded-lg bg-gray-50">
                  <span className="text-gray-700">{t.label} <code className="text-gray-400">{t.name}</code></span>
                  {badge(t.status)}
                </div>
              ))}
            </div>
          </div>

          <div>
            <span className="text-xs font-medium text-gray-600">Secuencia de seguimiento</span>
            <div className="space-y-1.5 mt-1.5">
              {steps.map((step, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="text-xs text-gray-500">Tras</span>
                  <input type="number" min={1} className="input text-sm w-20 py-1"
                    value={step.delay_hours}
                    onChange={e => setSteps(steps.map((s, j) => j === i ? { ...s, delay_hours: Number(e.target.value) } : s))}/>
                  <span className="text-xs text-gray-500">h, enviar</span>
                  <select className="input text-sm flex-1 py-1"
                    value={step.template_name}
                    onChange={e => setSteps(steps.map((s, j) => j === i ? { ...s, template_name: e.target.value } : s))}>
                    {(approved.length ? approved : templates).map(t => <option key={t.name} value={t.name}>{t.label}</option>)}
                  </select>
                  <button onClick={() => setSteps(steps.filter((_, j) => j !== i))} className="p-1 text-gray-400 hover:text-red-500"><Trash2 size={13}/></button>
                </div>
              ))}
            </div>
            <button onClick={() => setSteps([...steps, { delay_hours: 24, template_name: (templates[0]?.name ?? 'recordatorio_suave') }])}
              className="btn-ghost text-xs mt-1.5"><Plus size={12}/> Añadir paso</button>
            {approved.length === 0 && (
              <p className="text-[11px] text-amber-600 mt-1.5">Aún no hay plantillas aprobadas por WhatsApp. Créalas y espera su aprobación para que el seguimiento se envíe.</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* ── Panel editable (tras completar el wizard) ───────────────── */
function EditPanel({ form, setForm, onSave, saving, saveError, onReconfigure }: {
  form: AgentSettings; setForm: (f: AgentSettings) => void; onSave: () => void; saving: boolean; saveError: boolean; onReconfigure: () => void;
}) {
  const objectiveLabels = OBJECTIVES.filter(o => form.ai_agent_objectives.includes(o.id)).map(o => o.label);
  const toggleObjective = (id: string) => {
    const has = form.ai_agent_objectives.includes(id);
    setForm({ ...form, ai_agent_objectives: has ? form.ai_agent_objectives.filter(o => o !== id) : [...form.ai_agent_objectives, id] });
  };
  return (
    <div className="card p-6 space-y-5">
      <div className="border-b border-gray-100 pb-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-purple-50 flex items-center justify-center shrink-0"><Bot size={16} className="text-purple-600"/></div>
        <div className="flex-1">
          <h3 className="font-semibold text-gray-900">Agente IA de WhatsApp</h3>
          <p className="text-sm text-gray-500 mt-0.5">
            Objetivos: <span className="font-medium text-gray-700">{objectiveLabels.length ? objectiveLabels.join(', ') : '—'}</span>
            {form.ai_agent_business_type && <> · {form.ai_agent_business_type}</>}
          </p>
        </div>
        <button onClick={onReconfigure} className="btn-ghost text-sm"><Settings2 size={13}/> Reconfigurar</button>
      </div>

      <div>
        <label className="label">Objetivos del agente (puedes elegir varios)</label>
        <div className="grid sm:grid-cols-2 gap-2">
          {OBJECTIVES.map(o => {
            const Icon = o.icon;
            const active = form.ai_agent_objectives.includes(o.id);
            return (
              <button key={o.id} onClick={() => toggleObjective(o.id)}
                className={`text-left p-3 rounded-xl border transition-colors ${active ? 'border-[var(--primary)] bg-[var(--primary-light)]' : 'border-gray-100 hover:border-gray-200'}`}>
                <div className="flex items-center gap-2 mb-1">
                  {active ? <Check size={15} className="text-[var(--primary)]"/> : <Icon size={15} className="text-gray-400"/>}
                  <span className="text-sm font-medium text-gray-900">{o.label}</span>
                </div>
                <div className="text-xs text-gray-500">{o.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        <Toggle
          checked={form.ai_agent_use_name}
          onChange={v => setForm({ ...form, ai_agent_use_name: v })}
          label="Personalizar con el nombre del cliente"
          desc="Si el número está vinculado a un cliente de facturación, el agente lo llama por su nombre."
        />
        <Toggle
          checked={form.ai_agent_use_billing_status}
          onChange={v => setForm({ ...form, ai_agent_use_billing_status: v })}
          label="Estado de presupuestos y facturas"
          desc="Puede decir si un presupuesto está aceptado/en proceso y pasar el enlace de pago de una factura pendiente. Nunca revela NIF, dirección u otros datos personales."
        />
        <Toggle
          checked={form.ai_agent_use_knowledge_base}
          onChange={v => setForm({ ...form, ai_agent_use_knowledge_base: v })}
          label="Base de conocimiento (servicios, FAQs)"
          desc="Usa los documentos configurados en la pestaña 'Base de conocimiento IA' para informar sobre tus servicios."
        />
      </div>

      <PromptEditor form={form} setForm={setForm}/>

      <FollowupPanel form={form} setForm={setForm}/>

      <div>
        <label className="label">Límite de respuestas automáticas por conversación</label>
        <input
          type="number" min={1} className="input w-32"
          value={form.ai_agent_max_replies}
          onChange={e => setForm({ ...form, ai_agent_max_replies: Number(e.target.value) })}
        />
        <p className="text-xs text-gray-400 mt-1">Al alcanzar este número el agente se pausa en esa conversación (evita bucles); reactívalo con el botón "IA off" del inbox.</p>
      </div>

      {saveError && <p className="text-xs text-red-500">Error al guardar la configuración.</p>}
      <div className="flex justify-end">
        <button onClick={onSave} disabled={saving} className="btn-primary text-sm disabled:opacity-40">
          {saving ? <Loader2 size={13} className="animate-spin"/> : <Save size={13}/>} Guardar
        </button>
      </div>
    </div>
  );
}

export default function AgentSettingsSection() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery<AgentSettings>({
    queryKey: ['ai-agent-settings'],
    queryFn: () => api.get('/ai-knowledge/agent-settings').then(r => r.data),
  });

  const [form, setForm] = useState<AgentSettings | null>(null);
  useEffect(() => { if (data && !form) setForm(data); }, [data]);
  const [reconfigure, setReconfigure] = useState(false);
  const [manual, setManual] = useState(false);
  // Solo responde al administrador; para los demás (o si falla) queda el asistente de siempre.
  const { data: setup, isLoading: setupLoading } = useQuery(setupStatusQuery);

  const save = useMutation({
    mutationFn: (patch: AgentSettings) => api.patch('/ai-knowledge/agent-settings', patch).then(r => r.data),
    onSuccess: (updated) => { setForm(updated); qc.invalidateQueries({ queryKey: ['ai-agent-settings'] }); },
  });

  if (isLoading || setupLoading || !form) return (
    <div className="card p-6"><Loader2 className="animate-spin text-gray-300" size={20}/></div>
  );

  const showWizard = !form.ai_agent_setup_completed || reconfigure;

  if (showWizard && setup && !manual) {
    return (
      <AgentSetup
        status={setup} onManual={() => setManual(true)}
        // Al guardar se queda en pantalla hasta que pulse «Terminar»; mientras, el formulario coge lo nuevo.
        onSaved={() => { setReconfigure(true); api.get('/ai-knowledge/agent-settings').then(r => { setForm(r.data); qc.setQueryData(['ai-agent-settings'], r.data); }).catch(() => undefined); }}
        onClose={form.ai_agent_setup_completed ? () => setReconfigure(false) : undefined}
      />
    );
  }

  if (showWizard) {
    return (
      <SetupWizard
        form={form} setForm={(f) => setForm(f)} saving={save.isPending}
        onFinish={() => save.mutate({ ...form, ai_agent_setup_completed: true }, { onSuccess: () => { setReconfigure(false); setManual(false); qc.invalidateQueries({ queryKey: ['agent-setup'] }); } })}
        onAssistant={setup ? () => setManual(false) : undefined}
      />
    );
  }

  return (
    <EditPanel
      form={form} setForm={(f) => setForm(f)}
      onSave={() => save.mutate(form)} saving={save.isPending} saveError={save.isError}
      onReconfigure={() => setReconfigure(true)}
    />
  );
}
