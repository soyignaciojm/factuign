import { createHash, createHmac, timingSafeEqual } from 'crypto';
import type { SaasProduct } from './saas.products';

export const DAY = 86_400_000;
export const HOUR = 3_600_000;

export type SaasStatus = 'pending_verification' | 'waiting' | 'provisioning' | 'trial' | 'active' | 'suspended' | 'expired' | 'deleting' | 'deleted' | 'failed';

export interface SaasInstance {
  id: string; tenant_id: string; slug: string; status: SaasStatus;
  name: string | null; company: string | null; email: string | null; phone: string | null;
  email_hash: string; email_domain: string | null;
  verify_token_hash: string | null; verify_expires_at: string | null;
  consent_at: string | null; marketing: boolean; source: string;
  url: string | null; provision_error: string | null; ready_at: string | null; stopped: boolean;
  license_key: string | null; license_kind: 'trial' | 'subscription' | null; license_valid_until: string | null;
  trial_ends_at: string | null; delete_after: string | null; suspended_reason: string | null;
  notices: Record<string, string>; delete_warned_at: string | null;
  client_id: string | null; stripe_customer_id: string | null; stripe_subscription_id: string | null;
  deleted_at: string | null; deletion_report: any; created_at: string; updated_at: string;
  /** Desde la migración 036. Sin ella no existen: todo es OneWay. */
  product?: SaasProduct; max_users?: number | null;
  /** Desde la migración 040. Sin ella todo es el plan «base». */
  plan?: string | null;
}

/** Nombres que no puede llevar una instalación (coinciden con los que rechaza el servidor de instalaciones). */
export const RESERVED_SLUGS = new Set(['www', 'api', 'app', 'admin', 'prov', 'mail', 'smtp', 'imap', 'ftp', 'ns', 'ns1', 'ns2', 'status', 'prueba', 'test', 'demo', 'root', 'soporte', 'support', 'static', 'cdn', 'prueba-interna']);

/** «Gestoría López & Hijos, S.L.» → «gestoria-lopez-hijos». Siempre válido para el servidor de instalaciones. */
export function slugify(text: string): string {
  let s = String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\b(s\.?l\.?u?\.?|s\.?a\.?|s\.?c\.?p?\.?)\s*$/i, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 24).replace(/-$/, '');
  if (s.length < 3) s = `cliente-${s}`.replace(/-$/, '');
  if (s.length < 3 || RESERVED_SLUGS.has(s)) s = `${s}-app`.replace(/^-/, 'cliente-');
  return s;
}

export const validSlug = (s: string) => /^[a-z0-9][a-z0-9-]{2,30}$/.test(s) && !s.endsWith('-') && !s.includes('--') && !RESERVED_SLUGS.has(s);

export const validEmail = (e: string) => /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(e) && e.length <= 160;

/** Correo sin los trucos para repetir prueba: mayúsculas, «+etiqueta» y los puntos de Gmail. */
export function normalizeEmail(email: string): string {
  const e = String(email ?? '').trim().toLowerCase();
  const at = e.lastIndexOf('@');
  if (at < 1) return e;
  let local = e.slice(0, at).split('+')[0];
  let domain = e.slice(at + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.replace(/\./g, '');
  return `${local}@${domain}`;
}

/** Huella del correo: es lo único que se conserva de una instalación borrada, para no repetir la prueba. */
export function emailHash(email: string, secret: string): string {
  return createHmac('sha256', `saas-email:${secret}`).update(normalizeEmail(email)).digest('hex');
}

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

const DISPOSABLE = new Set(['mailinator.com', 'guerrillamail.com', 'guerrillamail.net', '10minutemail.com', 'tempmail.com', 'temp-mail.org', 'yopmail.com', 'trashmail.com', 'sharklasers.com', 'getnada.com', 'maildrop.cc', 'throwawaymail.com', 'fakeinbox.com', 'dispostable.com', 'mohmal.com', 'emailondeck.com', 'tempail.com', 'mintemail.com', 'moakt.com', 'tmpmail.org', 'tmpmail.net', 'mailnesia.com', 'spamgourmet.com', 'mytemp.email', 'burnermail.io']);
export const isDisposable = (domain: string) => DISPOSABLE.has(domain);
const FREE = new Set(['gmail.com', 'hotmail.com', 'hotmail.es', 'outlook.com', 'outlook.es', 'yahoo.com', 'yahoo.es', 'icloud.com', 'live.com', 'msn.com', 'proton.me', 'protonmail.com', 'me.com', 'gmx.com', 'gmx.es', 'telefonica.net', 'movistar.es', 'orange.es', 'ono.com']);
export const isFreeDomain = (domain: string) => FREE.has(domain);

/** Enlace firmado con caducidad (acceso del titular, contratar). No es de un solo uso: cada clic genera el acceso en el momento. */
export function signToken(id: string, purpose: string, secret: string, ttlMs: number, now = Date.now()): string {
  const exp = Math.floor((now + ttlMs) / 1000);
  const mac = createHmac('sha256', `saas-${purpose}:${secret}`).update(`${id}.${exp}`).digest('base64url');
  return `${id}.${exp}.${mac}`;
}
export function readToken(token: string, purpose: string, secret: string, now = Date.now()): string | null {
  const [id, exp, mac] = String(token ?? '').split('.');
  if (!id || !exp || !mac || !/^\d+$/.test(exp)) return null;
  const good = createHmac('sha256', `saas-${purpose}:${secret}`).update(`${id}.${exp}`).digest();
  let given: Buffer;
  try { given = Buffer.from(mac, 'base64url'); } catch { return null; }
  if (given.length !== good.length || !timingSafeEqual(given, good)) return null;
  return Number(exp) * 1000 >= now ? id : null;
}

export function daysLeft(until: string | null, now = Date.now()): number | null {
  if (!until) return null;
  return Math.max(0, Math.ceil((Date.parse(until) - now) / DAY));
}

export type LifecycleStep =
  | { do: 'none' }
  | { do: 'notice'; days: 7 | 3 | 1 }
  | { do: 'expire' }
  | { do: 'notice_expired' }
  | { do: 'warn_delete' }
  | { do: 'delete' };

/**
 * Qué toca hacer ahora con una prueba. Función pura: no envía ni borra nada.
 * Regla del borrado: solo cuando ha pasado la fecha Y hace al menos 24 h que salió bien un aviso
 * que decía cuándo se borraban los datos. Si ese aviso no salió, primero se avisa y se espera.
 */
export function lifecycleStep(inst: Pick<SaasInstance, 'status' | 'trial_ends_at' | 'delete_after' | 'notices' | 'delete_warned_at' | 'license_kind'>, now = Date.now()): LifecycleStep {
  if (inst.license_kind !== 'trial' || !inst.trial_ends_at) return { do: 'none' };
  const ends = Date.parse(inst.trial_ends_at);
  const notices = inst.notices ?? {};

  if (inst.status === 'trial') {
    if (now >= ends) return { do: 'expire' };
    const left = Math.ceil((ends - now) / DAY);
    for (const days of [1, 3, 7] as const) {
      if (left <= days) return notices[String(days)] ? { do: 'none' } : { do: 'notice', days };
    }
    return { do: 'none' };
  }

  if (inst.status === 'expired') {
    const deleteAt = Date.parse(inst.delete_after ?? inst.trial_ends_at);
    const warned = inst.delete_warned_at ? Date.parse(inst.delete_warned_at) : NaN;
    if (now >= deleteAt) {
      if (Number.isNaN(warned)) return { do: 'warn_delete' };
      return now - warned >= DAY ? { do: 'delete' } : { do: 'none' };
    }
    if (!notices.expired) return { do: 'notice_expired' };
  }
  return { do: 'none' };
}

/** «martes, 16 de diciembre de 2026, 10:30» en hora peninsular. */
export function fmtDate(iso: string | Date | null, withTime = true): string {
  if (!iso) return '';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(d);
}

export function madridHour(now = new Date()): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hour12: false }).format(now)) % 24;
}
