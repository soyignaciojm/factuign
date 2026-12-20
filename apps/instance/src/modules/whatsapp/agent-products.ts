import { BadRequestException } from '@nestjs/common';
import { randomBytes } from 'crypto';

/**
 * Lo que ofrece el negocio y para quién es cada cosa. El agente (WhatsApp, chat de la web y borradores de correo)
 * lo usa para decidir él qué encaja con lo que cuenta la persona, sin preguntarle «¿qué programa quieres?».
 * Cada negocio tiene los suyos: se rellenan con el asistente de instalación o en Configuración → Agente IA y se
 * guardan en `tenants.business.products`. Sin productos, el agente se apaña con el texto del negocio.
 * Aquí no van precios: los precios salen de la base de conocimiento y de las formaciones.
 */
export interface AgentProduct {
  id: string;
  name: string;
  active: boolean;
  kind: 'producto' | 'servicio' | 'programa' | 'consultoria' | 'formacion' | 'formacion_consultoria';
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
  { key: 'servicio', title: 'Servicio' },
  { key: 'producto', title: 'Producto' },
  { key: 'programa', title: 'Programa o aplicación' },
  { key: 'consultoria', title: 'Consultoría o proyecto a medida' },
  { key: 'formacion', title: 'Formación' },
  { key: 'formacion_consultoria', title: 'Formación y consultoría' },
];

export const MAX_PRODUCTS = 12;
const KIND_KEYS = PRODUCT_KINDS.map(k => k.key);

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
    const kind = KIND_KEYS.includes(raw?.kind) ? raw.kind : 'servicio';
    return { id, name, active: raw?.active !== false, kind, what, who, signals: clean(raw?.signals, 600), not_for: clean(raw?.not_for, 400), extras: clean(raw?.extras, 400), next: clean(raw?.next, 200) };
  });
}

/** Lo guardado en el perfil del negocio: un producto estropeado se salta, nunca deja al agente sin los demás. */
export function normalizeProducts(value: unknown): AgentProduct[] {
  const out: AgentProduct[] = [];
  for (const raw of Array.isArray(value) ? value.slice(0, MAX_PRODUCTS) : []) {
    try {
      const p = checkProducts([raw])[0];
      if (!out.some(x => x.id === p.id)) out.push(p);
    } catch { /* se salta */ }
  }
  return out;
}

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
    : 'LO QUE OFRECEMOS Y PARA QUIÉN ES CADA COSA. Qué encaja lo decides TÚ por lo que la persona cuenta de su problema: NUNCA le preguntes qué producto o qué servicio quiere, ni le recites la lista. Mientras no sepas lo bastante de su caso, sigue preguntando por su problema. Cuando lo tengas claro, háblale solo de lo que encaja, con sus propias palabras y por qué le sirve a él, y llévale al siguiente paso de eso. Si pregunta expresamente por otra cosa de la lista, explícasela en una o dos frases y dile con honestidad si es o no lo que resuelve su caso. Si nada encaja, díselo y deja nota para que le llamen.';
  const now = !campaign && assigned?.product
    ? `\nPor lo que ha contado hasta ahora, lo que encaja es «${assigned.product.name}»${assigned.why ? ` (${assigned.why})` : ''}. Cíñete a eso salvo que lo que diga a partir de ahora lo cambie.`
    : '';
  return `${head}\n${productLines(products)}${now}`;
}
