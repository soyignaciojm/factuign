import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Plus, Trash2, Bot, GraduationCap, Briefcase } from 'lucide-react';

/** Datos propios de un proyecto de formación (columna `training` del proyecto). */
export interface TrainingData {
  modality: 'presencial' | 'online' | 'mixta';
  location: string;
  audience: string;
  features: string;
  price: number | string;
  capacity: number | string;
  attendees: number | string;
  signup_url: string;
  agent_notes: string;
  agent_enabled: boolean;
  /** Curso de Systeme.io al que se da acceso cuando el alumno paga. */
  systeme_course?: { id: number; name: string; url?: string } | null;
  /** El agente puede inscribir él solo y enviar la factura con el enlace de pago. */
  agent_can_enroll?: boolean;
  /** Comisión de Stripe por cobro: porcentaje + importe fijo. */
  stripe_pct: number | string;
  stripe_fixed: number | string;
  /** Alumnos (clientes) apuntados; los gestiona la ficha de la formación, no el formulario. */
  students?: { client_id: string; added_at?: string }[];
  expenses: { concept: string; amount: number | string }[];
}

export type ProjectKind = 'client' | 'training';

export const emptyTraining = (): TrainingData => ({
  modality: 'presencial', location: '', audience: '', features: '', price: '', capacity: '', attendees: '',
  signup_url: '', agent_notes: '', agent_enabled: true, stripe_pct: 5.4, stripe_fixed: 0.3, expenses: [],
});

export function trainingFrom(raw: any): TrainingData {
  const t = raw && typeof raw === 'object' ? raw : {};
  return {
    ...emptyTraining(), ...t,
    price: t.price || '', capacity: t.capacity || '', attendees: t.attendees || '',
    agent_enabled: t.agent_enabled !== false,
    stripe_pct: t.stripe_pct ?? 5.4, stripe_fixed: t.stripe_fixed ?? 0.3,
    expenses: Array.isArray(t.expenses) ? t.expenses.map((e: any) => ({ concept: e?.concept ?? '', amount: e?.amount ?? '' })) : [],
  };
}

const num = (v: unknown) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };

/** Cuentas de la formación: lo que entra, lo que cuesta, lo que se queda Stripe y lo que queda limpio. */
export function trainingEconomics(t: TrainingData) {
  // Inscritos: los alumnos dados de alta, o el número puesto a mano si es mayor.
  const price = num(t.price), attendees = Math.max(num(t.attendees), t.students?.length ?? 0), capacity = num(t.capacity);
  const expenses = (t.expenses ?? []).reduce((a, e) => a + num(e.amount), 0);
  // Stripe cobra por cada pago: un porcentaje del importe más un fijo. Si la formación es gratuita no hay cobro.
  const feeEach = price > 0 ? price * num(t.stripe_pct) / 100 + num(t.stripe_fixed) : 0;
  const netEach = price - feeEach;
  const income = price * attendees;
  const fees = feeEach * attendees;
  return {
    price, attendees, capacity, expenses, income, fees, feeEach,
    profit: income - expenses - fees,
    fullIncome: price * capacity,
    fullProfit: (price - feeEach) * capacity - expenses,
    breakEven: netEach > 0 ? Math.ceil(expenses / netEach) : 0,
  };
}

export const MODALITY_LABELS: Record<string, string> = { presencial: 'Presencial', online: 'Online', mixta: 'Presencial y online' };

/* ── Selector de tipo de proyecto ─────────────────────────── */
export function KindSelector({ value, onChange }: { value: ProjectKind; onChange: (k: ProjectKind) => void }) {
  const options: { k: ProjectKind; title: string; text: string; Icon: typeof Briefcase }[] = [
    { k: 'client', title: 'Para un cliente', text: 'Un trabajo que haces para una empresa o persona.', Icon: Briefcase },
    { k: 'training', title: 'Formación propia', text: 'Un curso o taller que organizas tú, con sus costes y plazas.', Icon: GraduationCap },
  ];
  return (
    <div>
      <label className="label">Tipo de proyecto</label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Tipo de proyecto">
        {options.map(({ k, title, text, Icon }) => {
          const on = value === k;
          return (
            <button key={k} type="button" role="radio" aria-checked={on} onClick={() => onChange(k)}
              className={`text-left rounded-xl border p-3 flex gap-3 items-start transition-colors ${on ? 'bg-blue-50/60' : 'border-gray-200 hover:bg-gray-50'}`}
              style={on ? { borderColor: 'var(--primary)' } : undefined}>
              <Icon size={18} className="mt-0.5 shrink-0" style={{ color: on ? 'var(--primary)' : '#9ca3af' }}/>
              <span>
                <span className="block text-sm font-semibold text-gray-900">{title}</span>
                <span className="block text-xs text-gray-500 mt-0.5">{text}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ── Resumen económico ────────────────────────────────────── */
export function TrainingEconomics({ training, currency }: { training: TrainingData; currency: string }) {
  const e = trainingEconomics(training);
  const fmt = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: currency || 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions).format(n);
  const cell = (label: string, value: string) => (
    <div className="rounded-lg bg-gray-50 border border-gray-100 px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-gray-400">{label}</p>
      <p className="font-mono font-semibold text-sm mt-0.5 text-gray-900">{value}</p>
    </div>
  );
  const showFull = e.price > 0 && e.capacity > 0;
  const marker = (title: string, sub: string, value: number) => {
    const loss = value < 0;
    return (
      <div className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 ${loss ? 'bg-red-50 border-red-100' : 'bg-emerald-50 border-emerald-100'}`}>
        <div className="min-w-0">
          <p className={`text-[11px] uppercase tracking-wide font-semibold ${loss ? 'text-red-700' : 'text-emerald-700'}`}>{title}</p>
          <p className="text-xs text-gray-500 mt-0.5">{sub}</p>
        </div>
        <p className={`font-mono font-bold text-xl shrink-0 ${loss ? 'text-red-600' : 'text-emerald-700'}`}>{fmt(value)}</p>
      </div>
    );
  };
  return (
    <div className="space-y-2">
      {/* Marcadores: lo que queda limpio, con las plazas llenas y con los inscritos de ahora */}
      <div className={`grid grid-cols-1 gap-2 ${showFull ? 'sm:grid-cols-2' : ''}`}>
        {showFull && marker('Beneficio neto previsto', `Con las ${e.capacity} plazas llenas`, e.fullProfit)}
        {marker(showFull ? 'Beneficio neto ahora' : 'Beneficio neto', `Con ${e.attendees} ${e.attendees === 1 ? 'inscrito' : 'inscritos'}${e.attendees === 0 ? ' todavía' : ''}`, e.profit)}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {cell('Inscritos', e.capacity ? `${e.attendees} de ${e.capacity}` : String(e.attendees))}
        {cell('Ingresos', fmt(e.income))}
        {cell('Gastos', `− ${fmt(e.expenses)}`)}
        {cell('Comisiones Stripe', `− ${fmt(e.fees)}`)}
      </div>
      {(e.price > 0 || e.expenses > 0) && (
        <p className="text-xs text-gray-500">
          {e.price > 0 && <>Stripe se queda {fmt(e.feeEach)} de cada inscripción. </>}
          {e.price > 0 && e.expenses > 0 && e.breakEven > 0 && <>Cubres gastos con {e.breakEven} {e.breakEven === 1 ? 'inscrito' : 'inscritos'}. </>}
          Beneficio neto = ingresos − gastos − comisiones de Stripe.
        </p>
      )}
    </div>
  );
}

/* ── Campos del formulario ────────────────────────────────── */
export function TrainingFields({ value, onChange, currency }: {
  value: TrainingData; onChange: (t: TrainingData) => void; currency: string;
}) {
  const set = <K extends keyof TrainingData>(k: K, v: TrainingData[K]) => onChange({ ...value, [k]: v });
  const online = value.modality !== 'presencial';
  const courses = useQuery<{ id: number; name: string; active: boolean; url?: string }[]>({
    queryKey: ['systeme-courses'], enabled: online, staleTime: 5 * 60000, retry: false,
    queryFn: () => api.get('/projects/systeme-courses').then(r => r.data ?? []),
  });
  const setExpense = (i: number, patch: Partial<TrainingData['expenses'][number]>) =>
    set('expenses', value.expenses.map((e, j) => (j === i ? { ...e, ...patch } : e)));

  return (
    <div className="space-y-5">
      {/* Cómo es */}
      <section className="rounded-xl border border-gray-100 p-4 space-y-4">
        <h3 className="text-sm font-semibold text-gray-900">Cómo es la formación</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="label" htmlFor="tr-modality">Modalidad</label>
            <select id="tr-modality" className="input" value={value.modality} onChange={e => set('modality', e.target.value as TrainingData['modality'])}>
              <option value="presencial">Presencial</option>
              <option value="online">Online</option>
              <option value="mixta">Presencial y online</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="tr-location">{value.modality === 'online' ? 'Plataforma' : 'Lugar'}</label>
            <input id="tr-location" className="input" value={value.location} onChange={e => set('location', e.target.value)} maxLength={200}
              placeholder={value.modality === 'online' ? 'Zoom, Google Meet…' : 'Academia MACU, Málaga'}/>
          </div>
          {online && (
            <div className="sm:col-span-2 rounded-lg border border-blue-100 bg-blue-50/40 p-3">
              <label className="label" htmlFor="tr-course">Curso en Systeme.io</label>
              <select id="tr-course" className="input" value={value.systeme_course?.id ?? ''} disabled={courses.isLoading}
                onChange={e => { const c = (courses.data ?? []).find(x => String(x.id) === e.target.value); set('systeme_course', c ? { id: c.id, name: c.name, url: c.url ?? '' } : null); }}>
                <option value="">{courses.isLoading ? 'Cargando cursos…' : 'Sin curso — no se da acceso automático'}</option>
                {/* El curso guardado siempre aparece, aunque la lista no haya cargado */}
                {value.systeme_course && !(courses.data ?? []).some(c => c.id === value.systeme_course!.id) && <option value={value.systeme_course.id}>{value.systeme_course.name}</option>}
                {(courses.data ?? []).map(c => <option key={c.id} value={c.id}>{c.name}{c.active ? '' : ' (sin publicar)'}</option>)}
              </select>
              {courses.isError
                ? <p className="text-xs text-red-500 mt-1">{(courses.error as any)?.response?.data?.message ?? 'No se han podido leer los cursos de Systeme.io.'}</p>
                : <p className="text-xs text-gray-500 mt-1">Cuando un alumno paga su factura se le da acceso a este curso y se le avisa por correo, sin que tengas que hacer nada.</p>}
            </div>
          )}
          <div className="sm:col-span-2">
            <label className="label" htmlFor="tr-audience">A quién va dirigida</label>
            <textarea id="tr-audience" rows={2} className="input resize-none" value={value.audience} onChange={e => set('audience', e.target.value)} maxLength={600}
              placeholder="Directivos y mandos de empresas de más de 10 personas que ya usan IA…"/>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="tr-features">Características</label>
            <textarea id="tr-features" rows={4} className="input" value={value.features} onChange={e => set('features', e.target.value)} maxLength={3000}
              placeholder="Qué se aprende, duración, qué incluye, requisitos, si se graba, si es bonificable…"/>
          </div>
        </div>
      </section>

      {/* Precio y plazas */}
      <section className="rounded-xl border border-gray-100 p-4 space-y-4">
        <h3 className="text-sm font-semibold text-gray-900">Precio, plazas y gastos</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="label" htmlFor="tr-price">Precio por asistente ({currency})</label>
            <input id="tr-price" type="number" min="0" step="0.01" className="input" value={value.price} onChange={e => set('price', e.target.value)} placeholder="0 si es gratuita"/>
          </div>
          <div>
            <label className="label" htmlFor="tr-capacity">Plazas</label>
            <input id="tr-capacity" type="number" min="0" step="1" className="input" value={value.capacity} onChange={e => set('capacity', e.target.value)}/>
          </div>
          <div>
            <label className="label" htmlFor="tr-attendees">Inscritos sin dar de alta</label>
            <input id="tr-attendees" type="number" min="0" step="1" className="input" value={value.attendees} onChange={e => set('attendees', e.target.value)}/>
          </div>
        </div>

        <p className="text-xs text-gray-400 -mt-2">
          Los alumnos que añadas dentro de la formación se cuentan solos. Usa «Inscritos sin dar de alta» solo si hay más gente apuntada que todavía no tienes como cliente.
        </p>

        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="label mb-0">Gastos</label>
            <button type="button" onClick={() => set('expenses', [...value.expenses, { concept: '', amount: '' }])} className="btn-ghost text-xs py-1 px-2">
              <Plus size={12}/> Añadir gasto
            </button>
          </div>
          {value.expenses.length === 0 ? (
            <p className="text-xs text-gray-400">Sin gastos apuntados. Añade la sala, el catering, la publicidad, los materiales…</p>
          ) : (
            <div className="space-y-2">
              {value.expenses.map((e, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <div className="flex-1 min-w-0">
                    <input className="input" value={e.concept} onChange={ev => setExpense(i, { concept: ev.target.value })} maxLength={120}
                      placeholder="Concepto (sala, catering, publicidad…)" aria-label={`Concepto del gasto ${i + 1}`}/>
                  </div>
                  <div className="w-32 shrink-0">
                    <input type="number" min="0" step="0.01" className="input text-right" value={e.amount} onChange={ev => setExpense(i, { amount: ev.target.value })}
                      placeholder="0,00" aria-label={`Importe del gasto ${i + 1}`}/>
                  </div>
                  <button type="button" onClick={() => set('expenses', value.expenses.filter((_, j) => j !== i))}
                    className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded" aria-label={`Quitar el gasto ${i + 1}`}>
                    <Trash2 size={14}/>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="label" htmlFor="tr-stripe-pct">Comisión de Stripe (%)</label>
            <input id="tr-stripe-pct" type="number" min="0" max="100" step="0.01" className="input" value={value.stripe_pct} onChange={e => set('stripe_pct', e.target.value)}/>
          </div>
          <div>
            <label className="label" htmlFor="tr-stripe-fixed">Fijo por cobro ({currency})</label>
            <input id="tr-stripe-fixed" type="number" min="0" step="0.01" className="input" value={value.stripe_fixed} onChange={e => set('stripe_fixed', e.target.value)}/>
          </div>
          <p className="text-xs text-gray-400 sm:self-end sm:pb-2">
            Por defecto, lo que Stripe te está cobrando de verdad: 5,4 % + 0,30 por pago. Pon 0 si cobras por transferencia.
          </p>
        </div>

        <TrainingEconomics training={value} currency={currency}/>
      </section>

      {/* Agente de WhatsApp */}
      <section className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-4 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex gap-2">
            <Bot size={18} className="text-emerald-600 mt-0.5 shrink-0"/>
            <div>
              <h3 className="text-sm font-semibold text-gray-900">Contexto para el agente de WhatsApp</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                El agente ya recibe las fechas, la modalidad, el lugar, el precio, a quién va dirigida y las características de arriba.
                Deja de ofrecerla sola cuando llega la fecha de inicio.
              </p>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-gray-700 shrink-0 cursor-pointer">
            <input type="checkbox" checked={value.agent_enabled} onChange={e => set('agent_enabled', e.target.checked)}/>
            El agente puede ofrecerla
          </label>
        </div>
        <label className="flex items-start gap-2 text-sm text-gray-700 cursor-pointer rounded-lg bg-white border border-emerald-100 p-3">
          <input type="checkbox" className="mt-1" checked={value.agent_can_enroll === true} disabled={!value.agent_enabled}
            onChange={e => set('agent_can_enroll', e.target.checked)}/>
          <span>
            <span className="font-semibold text-gray-900">El agente puede inscribir él solo</span>
            <span className="block text-xs text-gray-500 mt-0.5">
              Cuando alguien le confirma que quiere apuntarse, lo da de alta como alumno (y como cliente si no lo era), emite su factura y se la envía por correo con el enlace de pago. A ti te llega un aviso por correo de cada inscripción.
            </span>
          </span>
        </label>
        <div>
          <label className="label" htmlFor="tr-signup">Enlace de inscripción o dossier</label>
          <input id="tr-signup" className="input" value={value.signup_url} onChange={e => set('signup_url', e.target.value)} maxLength={400} placeholder="https://…"/>
        </div>
        <div>
          <label className="label" htmlFor="tr-agent">Instrucciones para el agente</label>
          <textarea id="tr-agent" rows={4} className="input" value={value.agent_notes} onChange={e => set('agent_notes', e.target.value)} maxLength={3000}
            placeholder="Cómo son los clientes de esta formación, qué objeciones ponen, qué decir del precio, cuándo ofrecerla y cuándo no…"/>
        </div>
      </section>
    </div>
  );
}
