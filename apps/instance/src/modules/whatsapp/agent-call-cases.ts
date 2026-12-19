import { BadRequestException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'fs';
import { join } from 'path';

/**
 * Casos en los que el agente puede dar una videollamada. Antes eran tres y estaban escritos en el programa;
 * ahora son una lista que el administrador cambia desde Configuración → Agente IA y que se guarda en
 * agent-call-cases.json (fuera de git, como agent-rules.json). aiReply la lee cada vez que responde.
 */
export interface CallCase {
  id: string;
  name: string;
  active: boolean;
  /** A quién va dirigido: cuándo aplica este caso. */
  who: string;
  /** Lo que hay que saber antes de reservar (claves de KNOW). */
  know: string[];
  /** Preguntas propias que hay que haber hecho antes de reservar. */
  questions: string[];
  /** Lo que el programa le dice tal cual, una vez, antes de reservar. */
  tell: string;
  /** Qué hacer si la persona no encaja en este caso. */
  fallback: string;
}

/** Lo que se puede exigir saber. `arg` es el campo de book_appointment que también lo cubre. */
export const KNOW: { key: string; title: string; label: string; ask: string; arg?: string }[] = [
  { key: 'business', title: 'Su empresa y a qué se dedica', label: 'cómo se llama su empresa y a qué se dedica', ask: 'cómo se llama su empresa y a qué se dedica', arg: 'company' },
  { key: 'need', title: 'Qué necesita o qué quiere conseguir', label: 'qué necesita resolver exactamente', ask: 'qué necesita resolver exactamente', arg: 'need' },
  { key: 'tools', title: 'Cómo lo hacen hoy y qué herramientas usan', label: 'cómo lo hacen hoy y qué herramientas usan', ask: 'cómo lo gestionan ahora mismo y qué herramientas usan' },
  { key: 'volume', title: 'Cuántas personas son o qué volumen manejan', label: 'cuántas personas son o qué volumen manejan', ask: 'cuántas personas lo atienden o lo usarían (si son de varios departamentos, si hay gente en la calle) y qué volumen manejan al día, aproximado', arg: 'people' },
  { key: 'urgency', title: 'Para cuándo lo necesita', label: 'para cuándo lo necesita', ask: 'para cuándo lo necesita', arg: 'deadline' },
  { key: 'budget', title: 'Presupuesto aproximado (se pregunta una vez)', label: 'qué presupuesto aproximado maneja', ask: 'qué presupuesto aproximado maneja (pregúntalo una sola vez)', arg: 'budget' },
];
const KNOW_KEYS = KNOW.map(k => k.key);
const ALL = [...KNOW_KEYS];

export const DEFAULT_CASES: CallCase[] = [
  { id: 'formacion_empresa', name: 'Formación para el equipo de una empresa', active: true, who: 'Una empresa que quiere formación para su equipo.', know: ALL, questions: [], tell: '', fallback: '' },
  { id: 'consultoria_ia', name: 'Consultoría de IA o proyecto a medida', active: true, who: 'Una empresa o profesional que quiere consultoría de IA o un proyecto a medida (agentes, automatizaciones, CRM…).', know: ALL, questions: [], tell: '', fallback: '' },
  { id: 'centro_formacion', name: 'Centro de formación', active: true, who: 'Un centro de formación o academia que quiere que impartamos formación con ellos.', know: ALL, questions: [], tell: '', fallback: '' },
  {
    id: 'demo_aplicaciones', name: 'Demo de OneWay o Wayp', active: true,
    who: 'Una empresa o profesional interesado en nuestras aplicaciones OneWay (CRM con facturación) o Wayp (agente de IA para WhatsApp) que quiere verlas funcionando.',
    know: ['business', 'need', 'tools', 'volume'],
    questions: [], // qué aplicación encaja lo decide el agente por lo que cuenta (agent-products.ts), no se le pregunta
    tell: 'Antes de reservarla, para que lo tengas claro: la aplicación tiene un coste inicial de integración y después una cuota mensual. Incluye una plataforma para clientes desde la que puedes abrir y seguir tickets si surge cualquier incidencia.',
    fallback: 'Si por lo que cuenta nuestras aplicaciones ya creadas no le dan solución, díselo con claridad y proponle un desarrollo a medida: pasa entonces al caso de consultoría o proyecto a medida.',
  },
];

const FILE = join(process.cwd(), 'agent-call-cases.json');
export const MAX_CASES = 8;
export const MAX_QUESTIONS = 5;

let cache: { mtime: number; data: CallCase[] } | null = null;

// eslint-disable-next-line no-control-regex
const clean = (v: unknown, max: number) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);

/** Comprueba la lista que llega de la pantalla y la devuelve limpia. Función pura (probada). */
export function checkCallCases(value: unknown, newId: () => string = () => `caso_${randomBytes(4).toString('hex')}`): CallCase[] {
  if (!Array.isArray(value)) throw new BadRequestException('La lista de casos no es válida.');
  if (!value.length) throw new BadRequestException('Tiene que quedar al menos un caso. Si no quieres que el agente dé videollamadas, desactiva las citas en la agenda.');
  if (value.length > MAX_CASES) throw new BadRequestException(`Como mucho ${MAX_CASES} casos.`);
  const seen = new Set<string>();
  const out = value.map((raw: any) => {
    const name = clean(raw?.name, 80);
    if (name.length < 3) throw new BadRequestException('Cada caso necesita un nombre.');
    const who = clean(raw?.who, 400);
    if (who.length < 10) throw new BadRequestException(`Falta decir a quién va dirigido el caso «${name}».`);
    let id = /^[a-z][a-z0-9_]{2,39}$/.test(String(raw?.id ?? '')) ? String(raw.id) : newId();
    while (seen.has(id)) id = newId();
    seen.add(id);
    const know = KNOW_KEYS.filter(k => Array.isArray(raw?.know) && raw.know.includes(k));
    const questions = (Array.isArray(raw?.questions) ? raw.questions : []).map((q: unknown) => clean(q, 200)).filter(Boolean);
    if (questions.length > MAX_QUESTIONS) throw new BadRequestException(`Como mucho ${MAX_QUESTIONS} preguntas propias en «${name}».`);
    return { id, name, active: raw?.active !== false, who, know, questions, tell: clean(raw?.tell, 700), fallback: clean(raw?.fallback, 500) };
  });
  if (!out.some(c => c.active)) throw new BadRequestException('Tiene que quedar al menos un caso activo.');
  return out;
}

export function listCallCases(): CallCase[] {
  try {
    if (!existsSync(FILE)) return DEFAULT_CASES;
    const mtime = statSync(FILE).mtimeMs;
    if (cache && cache.mtime === mtime) return cache.data;
    const data = checkCallCases(JSON.parse(readFileSync(FILE, 'utf8')));
    cache = { mtime, data };
    return data;
  } catch {
    // Un archivo estropeado no debe dejar al agente sin casos: se usan los originales.
    return DEFAULT_CASES;
  }
}

export function saveCallCases(value: unknown): CallCase[] {
  const data = checkCallCases(value);
  const tmp = `${FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  renameSync(tmp, FILE);
  cache = null;
  return data;
}

export const activeCallCases = (): CallCase[] => listCallCases().filter(c => c.active);
export const callCase = (id: unknown): CallCase | undefined => activeCallCases().find(c => c.id === String(id ?? ''));

/** Bloque para el agente con los casos en vigor. Pura (probada). */
export function callCasesBlock(cases: CallCase[]): string {
  const lines = cases.map(c => {
    const know = KNOW.filter(k => c.know.includes(k.key)).map(k => k.label);
    const parts = [`- ${c.name} (reason_type «${c.id}»): ${c.who}`];
    if (know.length) parts.push(`Antes de ofrecer o reservar tienes que saber: ${know.join('; ')}.`);
    if (c.questions.length) parts.push(`Además tienes que haberle preguntado, de una en una: ${c.questions.join(' ')}`);
    if (c.tell) parts.push('Los costes y condiciones de este caso se los dice el sistema antes de reservar: no los adelantes tú ni inventes importes.');
    if (c.fallback) parts.push(`Si no encaja: ${c.fallback}`);
    return parts.join(' ');
  });
  return `CASOS CON DERECHO A VIDEOLLAMADA (solo estos; en cualquier otro, no hay videollamada):\n${lines.join('\n')}`;
}

/**
 * Lo que falta para poder reservar en un caso. `args` son los datos de book_appointment, `data` la ficha de la
 * conversación y `budgetAsked` si ya se le preguntó por el presupuesto. Pura (probada).
 */
export function callCaseMissing(c: CallCase, args: Record<string, any>, data: Record<string, any>, budgetAsked: boolean): string[] {
  const empty = (v: unknown) => { const x = String(v ?? '').trim().toLowerCase(); return !x || /^(no (lo )?(ha )?(especific|indic|dich|mencion|sab|se sabe|const)|sin (especificar|definir|datos)|n\/?a|desconocid|pendiente|-+$|\?+$)/.test(x); };
  const missing: string[] = [];
  for (const k of KNOW) {
    if (!c.know.includes(k.key)) continue;
    const has = (k.arg && !empty(args?.[k.arg])) || !empty(data?.[k.key]);
    if (has || (k.key === 'budget' && budgetAsked)) continue;
    missing.push(k.ask);
  }
  const answers: unknown[] = Array.isArray(args?.answers) ? args.answers : [];
  c.questions.forEach((q, i) => { if (empty(answers[i])) missing.push(q.replace(/^¿|\?$/g, '')); });
  return missing;
}
