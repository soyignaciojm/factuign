/**
 * Productos que se venden con licencia desde este panel. Cada uno tiene su propio servidor de
 * instalaciones, su dominio y sus precios; comparten la tabla, el ciclo de vida y el aviso de pagos.
 */
export type SaasProduct = 'oneway' | 'wayp';
export const PRODUCTS: SaasProduct[] = ['oneway', 'wayp'];
export const productOf = (v: unknown): SaasProduct => (v === 'wayp' ? 'wayp' : 'oneway');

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
  },
};

const raw = (k: string) => String(process.env[k] ?? '').trim();
/** Nombre de la variable de un producto: envName('wayp', 'PROV_URL') → SAAS_WAYP_PROV_URL. */
export const envName = (p: SaasProduct, key: string) => `${PRODUCT[p].prefix}${key}`;
/** Valor de la variable de un producto (siempre leído en el momento: se cambian en caliente). */
export const penv = (p: SaasProduct, key: string) => raw(envName(p, key));

/** Usuarios que incluye una licencia de Wayp si no se indica otra cosa. */
export function defaultUsers(p: SaasProduct): number | null {
  if (!PRODUCT[p].users) return null;
  const n = Math.floor(Number(penv(p, 'DEFAULT_USERS')));
  return Number.isFinite(n) && n >= 1 ? n : 2;
}
export function validUsers(v: unknown): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 500 ? n : null;
}
