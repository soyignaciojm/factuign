import { BadRequestException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'fs';
import { join } from 'path';

/**
 * Lo que ofrece el negocio y para quién es cada cosa. El agente (WhatsApp, chat de la web y borradores de correo)
 * lo usa para decidir él qué encaja con lo que cuenta la persona, sin preguntarle «¿qué programa quieres?».
 * Lo cambia el administrador en Configuración → Agente IA y se guarda en agent-products.json (fuera de git).
 * Aquí no van precios: los precios salen de la base de conocimiento y de las formaciones.
 */
export interface AgentProduct {
  id: string;
  name: string;
  active: boolean;
  kind: 'programa' | 'consultoria' | 'formacion' | 'formacion_consultoria';
  /** Qué es y qué resuelve. */
  what: string;
  /** Para quién es. */
  who: string;
  /** Señales en lo que cuenta la persona que indican que encaja. */
  signals: string;
  /** Cuándo NO encaja. */
  not_for: string;
  /** Ampliaciones o combinaciones que se pueden comentar si el producto solo no basta. */
  extras: string;
  /** Siguiente paso al que se lleva a quien encaja. */
  next: string;
}

export const PRODUCT_KINDS: { key: AgentProduct['kind']; title: string }[] = [
  { key: 'programa', title: 'Programa o aplicación' },
  { key: 'consultoria', title: 'Consultoría o proyecto a medida' },
  { key: 'formacion', title: 'Formación' },
  { key: 'formacion_consultoria', title: 'Formación y consultoría' },
];

export const DEFAULT_PRODUCTS: AgentProduct[] = [
  {
    id: 'wayp', name: 'Wayp', active: true, kind: 'programa',
    what: 'Asistente de IA para el WhatsApp del negocio: contesta a los clientes cuando el equipo no puede, también fuera de horario, recoge lo que necesitan y deja las conversaciones ordenadas en una bandeja para que el equipo siga. Permite además campañas y mensajes automáticos por WhatsApp sin conocimientos técnicos.',
    who: 'Negocios que atienden a sus clientes por WhatsApp o por teléfono y no dan abasto: clínicas, centros de estética, gestorías, comercios, talleres, academias.',
    signals: 'Contestan el WhatsApp a mano; se les escapan mensajes o llamadas; les escriben fuera de horario; varias personas contestan desde el mismo número o hay gente en la calle que también responde; muchos mensajes repetidos al día; quieren avisar o recuperar a clientes por WhatsApp.',
    not_for: 'Quien no atiende a clientes por WhatsApp ni quiere hacerlo, o quien lo que necesita es facturar y llevar presupuestos (eso es OneWay).',
    extras: 'Wayp con pedidos, para negocios que venden o toman pedidos por WhatsApp.',
    next: 'Demo online con Ignacio para verlo funcionando con su caso.',
  },
  {
    id: 'oneway', name: 'OneWay', active: true, kind: 'programa',
    what: 'CRM con facturación: clientes, presupuestos, facturas y cobros en un mismo sitio, con seguimiento de lo pendiente.',
    who: 'Autónomos, consultores, formadores y pequeñas empresas de servicios que llevan clientes, presupuestos y facturas repartidos entre hojas de cálculo, correo y varios programas.',
    signals: 'Hacen presupuestos y facturas a mano o en Excel; pierden el seguimiento de presupuestos o de cobros; no saben qué tienen pendiente con cada cliente; quieren tener clientes y facturación juntos.',
    not_for: 'Quien solo busca atender mejor el WhatsApp (eso es Wayp) o quien necesita un programa hecho a su medida con procesos muy particulares (eso es un proyecto a medida).',
    extras: '',
    next: 'Demo online con Ignacio para verlo funcionando con su caso.',
  },
  {
    id: 'proyecto_a_medida', name: 'Consultoría de IA o proyecto a medida', active: true, kind: 'consultoria',
    what: 'Análisis del negocio y desarrollo a medida: agentes de IA, automatizaciones entre programas, CRM o herramientas internas hechas para su forma de trabajar.',
    who: 'Empresas con un proceso propio que ningún programa ya hecho resuelve, o que quieren conectar las herramientas que ya usan.',
    signals: 'Describe un proceso muy suyo; ya ha probado programas estándar y no le sirven; necesita conectar varios sistemas (ERP, CRM, web, WhatsApp); habla de automatizar tareas internas, no solo de atender clientes.',
    not_for: 'Quien tiene un problema que Wayp u OneWay ya resuelven tal cual: es más rápido y más barato empezar por ahí.',
    extras: 'Puede empezar con un programa ya hecho y ampliarse después a medida.',
    next: 'Videollamada de 30 minutos con Ignacio para entender el caso.',
  },
  {
    id: 'formacion_equipo', name: 'Formación en IA para el equipo de una empresa', active: true, kind: 'formacion_consultoria',
    what: 'Formación práctica en inteligencia artificial para el equipo de una empresa, adaptada a su sector y a sus tareas; puede acompañarse de consultoría para poner en marcha lo aprendido. Los centros de formación también pueden contratar a Ignacio para impartirla con ellos.',
    who: 'Empresas que quieren que su equipo use la IA en el día a día, y centros de formación o academias que buscan formador.',
    signals: 'Pregunta por formación para varias personas o para su empresa; quiere que el equipo aprenda a usar IA; pregunta por bonificación (FUNDAE) para trabajadores; es una academia que busca quien imparta.',
    not_for: 'Una persona sola que quiere formarse ella: lo suyo es una formación programada con fecha.',
    extras: 'Formación seguida de consultoría o de un proyecto a medida.',
    next: 'Videollamada de 30 minutos con Ignacio.',
  },
  {
    id: 'formacion_programada', name: 'Formaciones programadas', active: true, kind: 'formacion',
    what: 'Cursos con fecha abiertos a cualquier persona. Las fechas, el precio y el enlace son los de la lista de formaciones programadas.',
    who: 'Personas que quieren formarse ellas en IA: autónomos, directivos, profesionales.',
    signals: 'Pregunta por un curso, por fechas, por precio de un curso o por cómo apuntarse; dice que es para él o ella.',
    not_for: 'Empresas que quieren una formación cerrada para su equipo.',
    extras: '',
    next: 'Inscripción en la siguiente formación con fecha futura (o dossier); si no hay fecha, se le avisa cuando se abra.',
  },
];

const FILE = join(process.cwd(), 'agent-products.json');
export const MAX_PRODUCTS = 12;
const KIND_KEYS = PRODUCT_KINDS.map(k => k.key);

let cache: { mtime: number; data: AgentProduct[] } | null = null;

// eslint-disable-next-line no-control-regex
const clean = (v: unknown, max: number) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);

/** Comprueba la lista que llega de la pantalla y la devuelve limpia. Función pura (probada). */
export function checkProducts(value: unknown, newId: () => string = () => `prod_${randomBytes(4).toString('hex')}`): AgentProduct[] {
  if (!Array.isArray(value)) throw new BadRequestException('La lista de productos no es válida.');
  if (value.length > MAX_PRODUCTS) throw new BadRequestException(`Como mucho ${MAX_PRODUCTS} productos o servicios.`);
  const seen = new Set<string>();
  return value.map((raw: any) => {
    const name = clean(raw?.name, 80);
    if (name.length < 2) throw new BadRequestException('Cada producto o servicio necesita un nombre.');
    const what = clean(raw?.what, 700);
    if (what.length < 10) throw new BadRequestException(`Falta decir qué es y qué resuelve «${name}».`);
    const who = clean(raw?.who, 400);
    if (who.length < 5) throw new BadRequestException(`Falta decir para quién es «${name}».`);
    let id = /^[a-z][a-z0-9_]{1,39}$/.test(String(raw?.id ?? '')) ? String(raw.id) : newId();
    while (seen.has(id)) id = newId();
    seen.add(id);
    const kind = KIND_KEYS.includes(raw?.kind) ? raw.kind : 'programa';
    return { id, name, active: raw?.active !== false, kind, what, who, signals: clean(raw?.signals, 600), not_for: clean(raw?.not_for, 400), extras: clean(raw?.extras, 400), next: clean(raw?.next, 200) };
  });
}

export function listProducts(): AgentProduct[] {
  try {
    if (!existsSync(FILE)) return DEFAULT_PRODUCTS;
    const mtime = statSync(FILE).mtimeMs;
    if (cache && cache.mtime === mtime) return cache.data;
    const data = checkProducts(JSON.parse(readFileSync(FILE, 'utf8')));
    cache = { mtime, data };
    return data;
  } catch {
    // Un archivo estropeado no debe dejar al agente sin saber qué ofrece: se usan los originales.
    return DEFAULT_PRODUCTS;
  }
}

export function saveProducts(value: unknown): AgentProduct[] {
  const data = checkProducts(value);
  const tmp = `${FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  renameSync(tmp, FILE);
  cache = null;
  return data;
}

export const activeProducts = (): AgentProduct[] => listProducts().filter(p => p.active);

/** El producto de la lista que corresponde a un identificador o a un nombre (el de una campaña, p. ej.). Pura (probada). */
export function findProduct(products: AgentProduct[], idOrName: unknown): AgentProduct | undefined {
  const v = String(idOrName ?? '').trim().toLowerCase();
  if (!v) return undefined;
  return products.find(p => p.id === v) ?? products.find(p => p.name.toLowerCase() === v)
    ?? products.find(p => v.startsWith(p.name.toLowerCase()) || p.name.toLowerCase().startsWith(v));
}

/** Una línea por producto, para el agente y para quien clasifica la ficha. Pura (probada). */
export function productLines(products: AgentProduct[]): string {
  return products.map(p => [
    `- ${p.name} (id «${p.id}»): ${p.what}`,
    `Para quién: ${p.who}`,
    p.signals ? `Encaja si: ${p.signals}` : '',
    p.not_for ? `No encaja si: ${p.not_for}` : '',
    p.extras ? `Se puede ampliar con: ${p.extras}` : '',
    p.next ? `Siguiente paso: ${p.next}` : '',
  ].filter(Boolean).join(' ')).join('\n');
}

/**
 * Bloque para el agente. `assigned` es lo que la ficha dice que encaja (con su motivo); `campaign` indica que la
 * persona viene de una campaña con un producto fijo, que manda sobre esta lista. Pura (probada).
 */
export function productsBlock(products: AgentProduct[], assigned?: { product?: AgentProduct; why?: string }, campaign = false): string {
  if (!products.length) return '';
  const head = campaign
    ? 'LO QUE OFRECEMOS (esta persona viene de una campaña: manda el producto de la campaña; esta lista solo te sirve para contestar si pregunta por otra cosa y para saber si necesita una ampliación):'
    : 'LO QUE OFRECEMOS Y PARA QUIÉN ES CADA COSA. Qué encaja lo decides TÚ por lo que la persona cuenta de su problema: NUNCA le preguntes qué programa o qué servicio quiere, ni le recites la lista. Mientras no sepas lo bastante de su caso, sigue preguntando por su problema. Cuando lo tengas claro, háblale solo de lo que encaja, con sus propias palabras y por qué le sirve a él, y llévale al siguiente paso de eso. Si pregunta expresamente por otra cosa de la lista, explícasela en una o dos frases y dile con honestidad si es o no lo que resuelve su caso. Si nada encaja, díselo y deja nota para que le llamen.';
  const now = !campaign && assigned?.product
    ? `\nPor lo que ha contado hasta ahora, lo que encaja es «${assigned.product.name}»${assigned.why ? ` (${assigned.why})` : ''}. Cíñete a eso salvo que lo que diga a partir de ahora lo cambie.`
    : '';
  return `${head}\n${productLines(products)}${now}`;
}
