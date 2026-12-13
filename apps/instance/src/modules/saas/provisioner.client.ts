import { Injectable, Logger } from '@nestjs/common';
import { createHash, createHmac, randomBytes } from 'crypto';
import axios from 'axios';
import { SaasProduct, penv } from './saas.products';

export interface ProvStatus {
  slug: string;
  status: 'missing' | 'queued' | 'provisioning' | 'ready' | 'stopped' | 'failed';
  step?: string; error?: string | null; url?: string;
  containers_running?: number; containers_total?: number; disk_mb?: number;
}
export interface ProvCapacity { instances: number; max_instances: number; mem_available_mb: number; disk_free_mb: number; can_create: boolean }

export class ProvisionerError extends Error {
  constructor(message: string, public readonly status: number) { super(message); }
}

/** Cadena que se firma en cada orden. Tiene que coincidir con deploy/provisionador/server.js. */
export function provSigningString(ts: string, nonce: string, method: string, path: string, body: Buffer | string): string {
  return `${ts}.${nonce}.${method.toUpperCase()}.${path}.${createHash('sha256').update(body).digest('hex')}`;
}

/** Da órdenes a un servidor de instalaciones (cada producto tiene el suyo). Cada orden va firmada con el secreto compartido. */
export class ProvisionerApi {
  private readonly logger = new Logger(ProvisionerApi.name);
  constructor(private readonly product: SaasProduct) {}

  private base(): string { return penv(this.product, 'PROV_URL').replace(/\/+$/, ''); }
  private secret(): string { return penv(this.product, 'PROV_SECRET'); }
  configured(): boolean { return !!this.base() && this.secret().length >= 32; }

  private async call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, data?: unknown, timeout = 60000): Promise<T> {
    if (!this.configured()) throw new ProvisionerError('El servidor de instalaciones no está configurado (dirección y secreto).', 503);
    const body = data === undefined ? '' : JSON.stringify(data);
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = randomBytes(16).toString('hex');
    const signature = createHmac('sha256', this.secret()).update(provSigningString(ts, nonce, method, path, body)).digest('hex');
    try {
      const res = await axios.request({
        method, url: this.base() + path, data: body || undefined, timeout,
        headers: { 'Content-Type': 'application/json', 'X-Prov-Timestamp': ts, 'X-Prov-Nonce': nonce, 'X-Prov-Signature': signature },
        transformRequest: [(d) => d], validateStatus: () => true,
      });
      if (res.status >= 400) throw new ProvisionerError(String(res.data?.error ?? `respuesta ${res.status}`), res.status);
      return res.data as T;
    } catch (err: any) {
      if (err instanceof ProvisionerError) throw err;
      this.logger.warn(`${this.product} ${method} ${path}: ${err.message}`);
      throw new ProvisionerError('No se ha podido contactar con el servidor de instalaciones.', 502);
    }
  }

  capacity()                 { return this.call<ProvCapacity>('GET', '/capacity', undefined, 30000); }
  list()                     { return this.call<ProvStatus[]>('GET', '/instances', undefined, 60000); }
  status(slug: string)       { return this.call<ProvStatus>('GET', `/instances/${slug}`, undefined, 30000); }
  create(p: { slug: string; email: string; name: string; company: string; license_key: string }) { return this.call<ProvStatus>('POST', '/instances', p); }
  setEmail(slug: string, email: string) { return this.call<ProvStatus>('POST', `/instances/${slug}/email`, { email }, 90000); }
  retry(slug: string)        { return this.call<ProvStatus>('POST', `/instances/${slug}/retry`, {}); }
  restart(slug: string)      { return this.call<ProvStatus>('POST', `/instances/${slug}/restart`, {}, 200000); }
  stop(slug: string)         { return this.call<ProvStatus>('POST', `/instances/${slug}/stop`, {}, 200000); }
  start(slug: string)        { return this.call<ProvStatus>('POST', `/instances/${slug}/start`, {}, 200000); }
  backup(slug: string)       { return this.call<{ path: string; size_mb: number }>('POST', `/instances/${slug}/backup`, {}, 900000); }
  setLicense(slug: string, license_key: string) { return this.call<ProvStatus>('POST', `/instances/${slug}/license`, { license_key }, 200000); }
  accessLink(slug: string, type: 'recovery' | 'magiclink') { return this.call<{ url: string; type: string }>('POST', `/instances/${slug}/access-link`, { type }, 30000); }
  remove(slug: string)       { return this.call<{ slug: string; deleted: boolean; containers_left: number; volumes_left: number; networks_left: number; directory_left: boolean; at: string }>('DELETE', `/instances/${slug}`, { confirm: slug }, 320000); }
}

/** Punto de entrada: `of('wayp')` da el servidor de instalaciones de ese producto. */
@Injectable()
export class ProvisionerClient {
  private readonly apis: Record<SaasProduct, ProvisionerApi> = { oneway: new ProvisionerApi('oneway'), wayp: new ProvisionerApi('wayp') };
  of(product: SaasProduct = 'oneway'): ProvisionerApi { return this.apis[product] ?? this.apis.oneway; }
  configured(product: SaasProduct = 'oneway'): boolean { return this.of(product).configured(); }
}
