import type { CallCase } from '../../common/business-profile';

/**
 * Casos en los que el agente puede dar cita. La lista es de cada negocio (`tenants.business.call_cases`, en
 * Configuración → Negocio); aquí está lo que el agente hace con ella. Todo son funciones puras.
 */
/** Lo que se puede exigir saber. `arg` es el campo de book_appointment que también lo cubre. */
export const KNOW: { key: string; title: string; label: string; ask: string; arg?: string }[] = [
  { key: 'business', title: 'Su empresa y a qué se dedica', label: 'cómo se llama su empresa y a qué se dedica', ask: 'cómo se llama su empresa y a qué se dedica', arg: 'company' },
  { key: 'need', title: 'Qué necesita o qué quiere conseguir', label: 'qué necesita resolver exactamente', ask: 'qué necesita resolver exactamente', arg: 'need' },
  { key: 'tools', title: 'Cómo lo hacen hoy y qué herramientas usan', label: 'cómo lo hacen hoy y qué herramientas usan', ask: 'cómo lo gestionan ahora mismo y qué herramientas usan' },
  { key: 'volume', title: 'Cuántas personas son o qué volumen manejan', label: 'cuántas personas son o qué volumen manejan', ask: 'cuántas personas lo atienden o lo usarían (si son de varios departamentos, si hay gente en la calle) y qué volumen manejan al día, aproximado', arg: 'people' },
  { key: 'urgency', title: 'Para cuándo lo necesita', label: 'para cuándo lo necesita', ask: 'para cuándo lo necesita', arg: 'deadline' },
  { key: 'budget', title: 'Presupuesto aproximado (se pregunta una vez)', label: 'qué presupuesto aproximado maneja', ask: 'qué presupuesto aproximado maneja (pregúntalo una sola vez)', arg: 'budget' },
];
/** Bloque para el agente con los casos en vigor. Pura (probada). */
export function callCasesBlock(cases: CallCase[]): string {
  if (!cases.length) return 'CASOS CON DERECHO A CITA: ninguno. No ofrezcas ni reserves citas.';
  const lines = cases.map(c => {
    const know = KNOW.filter(k => c.know.includes(k.key)).map(k => k.label);
    const parts = [`- ${c.label} (reason_type «${c.key}»): ${c.when}`];
    if (know.length) parts.push(`Antes de ofrecer o reservar tienes que saber: ${know.join('; ')}.`);
    if (c.questions.length) parts.push(`Además tienes que haberle preguntado, de una en una: ${c.questions.join(' ')}`);
    if (c.tell) parts.push('Los costes y condiciones de este caso se los dice el sistema antes de reservar: no los adelantes tú ni inventes importes.');
    if (c.fallback) parts.push(`Si no encaja: ${c.fallback}`);
    return parts.join(' ');
  });
  return `CASOS CON DERECHO A CITA (solo estos; en cualquier otro, no hay cita):\n${lines.join('\n')}`;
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
    // En la ficha, «No lo sabe» o «No lo quiere decir» es que ya se le preguntó: cuenta como contestado.
    const has = (k.arg && !empty(args?.[k.arg])) || !empty(data?.[k.key]) || /^no lo (sabe|quiere)/i.test(String(data?.[k.key] ?? '').trim());
    if (has || (k.key === 'budget' && budgetAsked)) continue;
    missing.push(k.ask);
  }
  const answers: unknown[] = Array.isArray(args?.answers) ? args.answers : [];
  c.questions.forEach((q, i) => { if (empty(answers[i])) missing.push(q.replace(/^¿|\?$/g, '')); });
  return missing;
}

/** Todo lo que pide saber alguno de los casos: lo que hay que conocer mientras no se sepa en cuál encaja. Pura (probada). */
export function knowOfAll(cases: CallCase[]): string[] {
  return KNOW.map(k => k.key).filter(k => cases.some(c => c.know.includes(k)));
}
