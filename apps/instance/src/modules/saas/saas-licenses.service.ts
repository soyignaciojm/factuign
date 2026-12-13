import { Injectable } from '@nestjs/common';
import { createSign, createVerify, createPublicKey } from 'crypto';
import { PRODUCTS, SaasProduct } from './saas.products';

export type LicenseKind = 'trial' | 'subscription';

export interface LicensePayload {
  instance_id: string;
  tenant_name: string;
  plan: string;
  kind: LicenseKind;
  valid_until: string;
  issued_at: string;
  delete_after?: string;
  /** Solo Wayp: producto y tope de usuarios activos de la instalación. */
  product?: string;
  max_users?: number;
  /** Plan contratado (Wayp): 'pedidos' abre el servicio de pedidos; 'base', no. */
  tier?: string;
}

const b64 = (v: Buffer | string) => Buffer.from(v).toString('base64url');

/** Admite la clave en PEM (con los saltos como \n) o el PEM entero en base64. */
export function readPem(raw: string): string {
  const v = String(raw ?? '').trim().replace(/^"|"$/g, '');
  if (!v) return '';
  if (v.includes('BEGIN')) return v.replace(/\\n/g, '\n');
  const pem = Buffer.from(v, 'base64').toString('utf8');
  return pem.includes('BEGIN') ? pem : '';
}

/**
 * Emite y comprueba las licencias de las instalaciones de clientes (JWT RS256).
 * La clave privada solo existe aquí; cada instalación lleva la pública.
 */
@Injectable()
export class SaasLicensesService {
  /** Wayp puede firmar con su propio par (SAAS_WAYP_LICENSE_PRIVATE_KEY); si no lo tiene, usa el general. */
  private privateKey(product: SaasProduct = 'oneway'): string {
    const own = product === 'wayp' ? readPem(process.env.SAAS_WAYP_LICENSE_PRIVATE_KEY ?? '') : '';
    return own || readPem(process.env.LICENSE_PRIVATE_KEY ?? '');
  }

  configured(product: SaasProduct = 'oneway'): boolean { return !!this.privateKey(product); }

  /** Clave pública que hay que dar al servidor de instalaciones (sale de la privada). */
  publicKeyPem(product: SaasProduct = 'oneway'): string {
    const prv = this.privateKey(product);
    if (!prv) return '';
    return createPublicKey(prv).export({ type: 'spki', format: 'pem' }).toString();
  }

  issue(p: { instanceId: string; tenantName: string; kind: LicenseKind; validUntil: Date; deleteAfter?: Date | null; plan?: string; product?: SaasProduct; maxUsers?: number | null; tier?: string | null }): string {
    const prv = this.privateKey(p.product);
    if (!prv) throw new Error('Falta LICENSE_PRIVATE_KEY: no se pueden emitir licencias');
    const payload: LicensePayload = {
      instance_id: p.instanceId,
      tenant_name: p.tenantName,
      plan: p.plan ?? (p.kind === 'trial' ? 'prueba' : 'suscripcion'),
      kind: p.kind,
      valid_until: p.validUntil.toISOString(),
      issued_at: new Date().toISOString(),
      ...(p.kind === 'trial' && p.deleteAfter ? { delete_after: p.deleteAfter.toISOString() } : {}),
      ...(p.product && p.product !== 'oneway' ? { product: p.product } : {}),
      ...(p.maxUsers ? { max_users: p.maxUsers } : {}),
      ...(p.tier ? { tier: p.tier } : {}),
    };
    const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const body = b64(JSON.stringify(payload));
    const signer = createSign('RSA-SHA256');
    signer.update(`${head}.${body}`);
    return `${head}.${body}.${signer.sign(prv).toString('base64url')}`;
  }

  /** Devuelve el contenido solo si la firma es nuestra. No mira la fecha: eso lo decide quien llama. */
  verify(token: string): LicensePayload | null {
    try {
      const pubs = [...new Set(PRODUCTS.map(p => this.publicKeyPem(p)).filter(Boolean))];
      const parts = String(token ?? '').split('.');
      if (!pubs.length || parts.length !== 3) return null;
      const [head, body, sig] = parts;
      if (JSON.parse(Buffer.from(head, 'base64url').toString())?.alg !== 'RS256') return null;
      const signature = Buffer.from(sig, 'base64url');
      const ours = pubs.some(pub => { const v = createVerify('RSA-SHA256'); v.update(`${head}.${body}`); return v.verify(pub, signature); });
      if (!ours) return null;
      const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
      return typeof payload?.instance_id === 'string' ? payload : null;
    } catch { return null; }
  }
}
