/**
 * Productos que se venden con licencia desde este panel. Cada uno tiene su propio servidor de
 * instalaciones, su dominio y sus precios; comparten la tabla, el ciclo de vida y el aviso de pagos.
 */
export type SaasProduct = 'oneway' | 'wayp';
export const PRODUCTS: SaasProduct[] = ['oneway', 'wayp'];
export const productOf = (v: unknown): SaasProduct => (v === 'wayp' ? 'wayp' : 'oneway');

/** Planes de un producto: cada uno con sus precios y lo que incluye. «base» es el de siempre. */
export type SaasPlan = 'base' | 'pedidos';
export interface PlanDef {
  key: SaasPlan; name: string;
  /** Lo que incluye, para la pantalla. */
  includes: string;
  /** Trozo que se añade al nombre de sus variables de precio: SAAS_WAYP_PEDIDOS_STRIPE_PRICE_ID. */
  infix: string;
  /** Usuarios incluidos en la cuota. */
  users: number;
  /** Precios que propone el botón «Preparar Stripe» (extra = usuario adicional al mes; vacío = no se cobra). */
  suggested: { month: string; year: string; setup: string; extra: string };
}

interface ProductDef {
  name: string;
  /** Prefijo de sus variables: SAAS_PROV_URL para OneWay, SAAS_WAYP_PROV_URL para Wayp. */
  prefix: string;
  /** Lo que el cliente pierde si se borra la instalación, para los avisos. */
  data: string;
  /** Qué puede hacer nada más entrar, para el correo de bienvenida. */
  firstSteps: string;
  /** Aspecto de la página de pago. Las imágenes solo si este programa las sirve. */
  brand: { name: string; background: string; button: string; logo: string; icon: string };
  /** Precios que propone el botón «Preparar Stripe». */
  suggested: { month: string; year: string; setup: string };
  /** ¿Lleva tope de usuarios dentro de la licencia? */
  users: boolean;
  /** Planes que se venden. Sin lista, un único plan «base». */
  plans?: PlanDef[];
}

export const PRODUCT: Record<SaasProduct, ProductDef> = {
  oneway: {
    name: 'OneWay', prefix: 'SAAS_',
    data: 'clientes, facturas, conversaciones y ficheros',
    firstSteps: 'Dentro, en Ajustes, puedes conectar tu WhatsApp, tu correo y tu cuenta de cobros.',
    brand: { name: 'OneWay', background: '#ffffff', button: '#041c32', logo: '/marca/oneway-logo.png', icon: '/marca/icono-192.png' },
    suggested: { month: '99', year: '950', setup: '350' },
    users: false,
  },
  wayp: {
    name: 'Wayp', prefix: 'SAAS_WAYP_',
    data: 'contactos, conversaciones, pedidos y campañas',
    firstSteps: 'Dentro, en Configuración, puedes conectar tu WhatsApp y dar de alta a tu equipo.',
    brand: { name: 'Wayp', background: '#ffffff', button: '#0f172a', logo: '', icon: '' },
    suggested: { month: '79', year: '780', setup: '190' },
    users: true,
    plans: [
      { key: 'base', name: 'Wayp', includes: 'Agente de WhatsApp y campañas. Sin pedidos.', infix: '', users: 2, suggested: { month: '79', year: '780', setup: '190', extra: '' } },
      { key: 'pedidos', name: 'Wayp Pedidos', includes: 'Todo lo de Wayp y además pedidos por WhatsApp, catálogo y stock, portal del cliente y recordatorios. 3 comerciales y 1 de almacén.', infix: 'PEDIDOS_', users: 4, suggested: { month: '', year: '', setup: '', extra: '15' } },
    ],
  },
};

const raw = (k: string) => String(process.env[k] ?? '').trim();

/** Plan de una instalación: solo vale uno de los planes de su producto; cualquier otra cosa es «base». */
export function planOf(p: SaasProduct, v: unknown): SaasPlan {
  return (PRODUCT[p].plans ?? []).some(d => d.key === v) ? (v as SaasPlan) : 'base';
}
export function planDef(p: SaasProduct, plan: SaasPlan = 'base'): PlanDef | null {
  return (PRODUCT[p].plans ?? []).find(d => d.key === plan) ?? null;
}
/** Nombre con el que se vende: «OneWay», «Wayp», «Wayp Pedidos». */
export const planName = (p: SaasProduct, plan: SaasPlan = 'base') => planDef(p, plan)?.name ?? PRODUCT[p].name;

/**
 * Nombre de la variable de un producto: envName('wayp', 'PROV_URL') → SAAS_WAYP_PROV_URL.
 * Con plan (solo las de precios y usuarios): envName('wayp', 'STRIPE_PRICE_ID', 'pedidos') → SAAS_WAYP_PEDIDOS_STRIPE_PRICE_ID.
 */
export const envName = (p: SaasProduct, key: string, plan: SaasPlan = 'base') => `${PRODUCT[p].prefix}${planDef(p, plan)?.infix ?? ''}${key}`;
/** Valor de la variable de un producto (siempre leído en el momento: se cambian en caliente). */
export const penv = (p: SaasProduct, key: string, plan: SaasPlan = 'base') => raw(envName(p, key, plan));

/** Usuarios que incluye una licencia (según su plan) si no se indica otra cosa. */
export function defaultUsers(p: SaasProduct, plan: SaasPlan = 'base'): number | null {
  if (!PRODUCT[p].users) return null;
  const n = Math.floor(Number(penv(p, 'DEFAULT_USERS', plan)));
  return Number.isFinite(n) && n >= 1 ? n : (planDef(p, plan)?.users ?? 2);
}
/** Usuarios de más sobre los que incluye el plan: son los que se cobran aparte. */
export function extraUsers(p: SaasProduct, plan: SaasPlan, maxUsers: number | null | undefined): number {
  const included = defaultUsers(p, plan);
  if (!included) return 0;
  return Math.max(0, Math.floor(Number(maxUsers ?? included)) - included);
}
export function validUsers(v: unknown): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 500 ? n : null;
}
