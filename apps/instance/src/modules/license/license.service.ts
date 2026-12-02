import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createVerify } from 'crypto';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'fs';
import { resolve } from 'path';
import axios from 'axios';

export type LicenseStatus = 'valid' | 'grace' | 'expired' | 'unconfigured';
export type LicenseKind = 'trial' | 'subscription';
/** Por qué está bloqueada: sirve para enseñar el mensaje correcto al cliente. */
export type LicenseReason = 'trial_ended' | 'payment' | 'suspended' | 'invalid' | 'unconfigured' | null;

export interface LicensePayload {
  instance_id:  string;
  tenant_name:  string;
  plan:         string;
  kind?:        LicenseKind;
  valid_until:  string; // ISO
  issued_at:    string;
  /** Solo en prueba: cuándo se borran los datos si no se contrata. */
  delete_after?: string;
}

interface LicenseState {
  /** Última comprobación en línea correcta (ISO). Sobrevive a los reinicios. */
  last_check?: string;
  /** Licencia renovada recibida del servidor de licencias; manda sobre la del .env si es más nueva. */
  license_key?: string;
  /** El servidor de licencias la ha dado por revocada o suspendida. */
  revoked?: boolean;
  remote_reason?: string;
  delete_after?: string;
}

export interface LicenseView {
  status: LicenseStatus;
  reason: LicenseReason;
  kind: LicenseKind | null;
  plan: string | null;
  tenant: string | null;
  valid_until: string | null;
  days_left: number | null;
  delete_after: string | null;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

@Injectable()
export class LicenseService implements OnModuleInit, OnModuleDestroy {
  private static current: LicenseService | null = null;
  /** Para las tareas programadas: una instalación bloqueada no debe seguir trabajando por detrás. */
  static blocked(): boolean { return LicenseService.current?.isBlocked() ?? false; }
  static instance(): LicenseService | null { return LicenseService.current; }

  private readonly logger = new Logger(LicenseService.name);
  private state: LicenseState = {};
  private checkInterval: ReturnType<typeof setInterval> | null = null;
  /** Firma ya comprobada de cada licencia vista, para no repetir la operación en cada petición. */
  private readonly decoded = new Map<string, LicensePayload | null>();

  constructor(private config: ConfigService) {
    LicenseService.current = this;
  }

  async onModuleInit() {
    this.loadState();
    await this.checkLicense();
    const intervalH = Number(this.config.get('LICENSE_CHECK_INTERVAL_H', 24)) || 24;
    this.checkInterval = setInterval(() => { void this.checkLicense(); }, intervalH * HOUR);
    this.checkInterval.unref?.();
  }

  onModuleDestroy() {
    if (this.checkInterval) clearInterval(this.checkInterval);
    if (LicenseService.current === this) LicenseService.current = null;
  }

  // ── Configuración ─────────────────────────────────────────

  private cfg(key: string): string {
    return String(process.env[key] ?? this.config.get<string>(key) ?? '');
  }
  private required(): boolean { return this.cfg('LICENSE_REQUIRED') === 'true'; }
  /** Admite la clave en PEM (con los saltos como \n) o el PEM entero en base64, que no da problemas en un .env. */
  private publicKey(): string {
    const raw = this.cfg('LICENSE_PUBLIC_KEY').trim();
    if (!raw) return '';
    if (raw.includes('BEGIN')) return raw.replace(/\\n/g, '\n');
    const pem = Buffer.from(raw, 'base64').toString('utf8');
    return pem.includes('BEGIN') ? pem : '';
  }
  private statePath(): string {
    return resolve(process.cwd(), this.cfg('LICENSE_STATE_FILE') || '.license-state.json');
  }

  private loadState() {
    try {
      const p = this.statePath();
      if (existsSync(p)) this.state = JSON.parse(readFileSync(p, 'utf8')) ?? {};
    } catch (err: any) {
      this.logger.warn(`No se ha podido leer el estado de la licencia: ${err.message}`);
      this.state = {};
    }
  }

  private saveState() {
    try {
      const p = this.statePath();
      const tmp = `${p}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.state), { mode: 0o600 });
      renameSync(tmp, p);
    } catch (err: any) {
      this.logger.warn(`No se ha podido guardar el estado de la licencia: ${err.message}`);
    }
  }

  // ── Licencia en uso ───────────────────────────────────────

  /** Comprueba firma e instalación. Devuelve null si la licencia no es nuestra o no es para esta instalación. */
  private decode(token: string): LicensePayload | null {
    if (!token) return null;
    if (this.decoded.has(token)) return this.decoded.get(token)!;
    let payload = this.verifyJwt(token, this.publicKey());
    const instanceId = this.cfg('INSTANCE_ID');
    if (payload && instanceId && payload.instance_id !== instanceId) {
      this.logger.error('La licencia es de otra instalación');
      payload = null;
    }
    if (payload && Number.isNaN(Date.parse(payload.valid_until))) payload = null;
    this.decoded.set(token, payload);
    if (this.decoded.size > 20) this.decoded.delete(this.decoded.keys().next().value!);
    return payload;
  }

  /** La licencia vigente: la del .env o la renovada que haya llegado después, la que caduque más tarde. */
  private active(): { key: string; payload: LicensePayload | null } {
    const envKey = this.cfg('LICENSE_KEY');
    const envPayload = this.decode(envKey);
    const savedKey = this.state.license_key ?? '';
    const savedPayload = savedKey ? this.decode(savedKey) : null;
    if (savedPayload && (!envPayload || Date.parse(savedPayload.valid_until) >= Date.parse(envPayload.valid_until))) {
      return { key: savedKey, payload: savedPayload };
    }
    return { key: envKey, payload: envPayload };
  }

  /** Estado en este instante. Se calcula en cada llamada: la caducidad no espera a la siguiente comprobación. */
  view(now = Date.now()): LicenseView {
    const base: LicenseView = {
      status: 'unconfigured', reason: null, kind: null, plan: null, tenant: null,
      valid_until: null, days_left: null, delete_after: null,
    };

    const hasKey = !!(this.cfg('LICENSE_KEY') || this.state.license_key);
    if (!hasKey || !this.publicKey()) {
      return this.required() ? { ...base, status: 'expired', reason: 'unconfigured' } : base;
    }

    const { payload } = this.active();
    if (!payload) return { ...base, status: 'expired', reason: 'invalid' };

    const kind: LicenseKind = payload.kind === 'trial' ? 'trial' : 'subscription';
    const until = Date.parse(payload.valid_until);
    const filled: LicenseView = {
      ...base,
      kind,
      plan: payload.plan ?? null,
      tenant: payload.tenant_name ?? null,
      valid_until: payload.valid_until,
      days_left: Math.max(0, Math.ceil((until - now) / DAY)),
      delete_after: kind === 'trial' ? (this.state.delete_after ?? payload.delete_after ?? payload.valid_until) : null,
    };

    if (this.state.revoked) {
      const reason: LicenseReason = this.state.remote_reason === 'payment' ? 'payment'
        : kind === 'trial' && until <= now ? 'trial_ended' : 'suspended';
      return { ...filled, status: 'expired', reason };
    }

    if (until > now) return { ...filled, status: 'valid' };

    // Caducada. Una prueba termina sin margen; una suscripción tiene unas horas por si falla la renovación.
    if (kind === 'trial') return { ...filled, status: 'expired', reason: 'trial_ended' };
    const graceH = Number(this.config.get('LICENSE_GRACE_PERIOD_H', 72)) || 0;
    const last = this.state.last_check ? Date.parse(this.state.last_check) : NaN;
    const inGrace = !Number.isNaN(last) && now - until < graceH * HOUR;
    return inGrace ? { ...filled, status: 'grace' } : { ...filled, status: 'expired', reason: 'payment' };
  }

  getStatus(): LicenseStatus { return this.view().status; }
  getPayload(): LicensePayload | null { return this.active().payload; }
  getKey(): string { return this.active().key; }
  isBlocked(): boolean { return this.view().status === 'expired'; }

  // ── Comprobación en línea ─────────────────────────────────

  /** Pregunta al servidor de licencias. Si no hay red, se sigue con lo que ya se sabe. */
  async checkLicense(): Promise<LicenseStatus> {
    const cpUrl = this.cfg('CONTROL_PLANE_URL').replace(/\/+$/, '');
    const { key, payload } = this.active();

    if (cpUrl && key && payload) {
      try {
        const res = await axios.post(
          `${cpUrl}/api/licenses/verify`,
          { license_key: key },
          { timeout: 8000, headers: { 'X-Instance-Id': payload.instance_id } },
        );
        const data = res.data ?? {};
        this.state.last_check = new Date().toISOString();
        this.state.revoked = data.status === 'revoked';
        this.state.remote_reason = this.state.revoked ? String(data.reason ?? '') : undefined;
        if (typeof data.delete_after === 'string' || data.delete_after === null) {
          this.state.delete_after = data.delete_after ?? undefined;
        }
        // Licencia renovada (por ejemplo, tras cobrar la cuota): se adopta si es nuestra y para esta instalación.
        if (typeof data.license_key === 'string' && data.license_key !== key && this.decode(data.license_key)) {
          this.state.license_key = data.license_key;
          this.logger.log('Licencia renovada recibida del servidor de licencias');
        }
        this.saveState();
      } catch {
        this.logger.warn('Servidor de licencias inaccesible: se usa la comprobación local');
      }
    }

    const v = this.view();
    if (v.status === 'valid') this.logger.log(`Licencia válida hasta ${v.valid_until} (${v.kind})`);
    else if (v.status !== 'unconfigured') this.logger.warn(`Licencia: ${v.status}${v.reason ? ` (${v.reason})` : ''}`);
    else this.logger.warn('Licencia sin configurar: la instalación funciona sin comprobarla');
    return v.status;
  }

  /** Pide al servidor de licencias la dirección de pago para contratar o regularizar. */
  async checkoutUrl(): Promise<string | null> {
    const cpUrl = this.cfg('CONTROL_PLANE_URL').replace(/\/+$/, '');
    const { key, payload } = this.active();
    if (!cpUrl || !key || !payload) return null;
    try {
      const res = await axios.post(
        `${cpUrl}/api/licenses/checkout`,
        { license_key: key },
        { timeout: 15000, headers: { 'X-Instance-Id': payload.instance_id } },
      );
      return typeof res.data?.url === 'string' ? res.data.url : null;
    } catch (err: any) {
      this.logger.warn(`No se ha podido obtener el enlace de pago: ${err.message}`);
      return null;
    }
  }

  /**
   * Recuperar la contraseña cuando esta instalación no tiene correo propio configurado:
   * se pide al servidor de licencias que envíe el enlace. Solo lo hace para el titular.
   */
  async requestRecovery(email: string): Promise<boolean> {
    const cpUrl = this.cfg('CONTROL_PLANE_URL').replace(/\/+$/, '');
    const { key, payload } = this.active();
    if (!cpUrl || !key || !payload) return false;
    try {
      await axios.post(`${cpUrl}/api/licenses/recover`, { license_key: key, email }, { timeout: 15000, headers: { 'X-Instance-Id': payload.instance_id } });
      return true;
    } catch (err: any) {
      this.logger.warn(`No se ha podido pedir la recuperación de contraseña: ${err.message}`);
      return false;
    }
  }

  /** Verifica firma RS256 y extrae el payload del JWT */
  private verifyJwt(token: string, publicKeyPem: string): LicensePayload | null {
    try {
      const parts = token.split('.');
      if (parts.length !== 3) return null;

      const [header, payload, signature] = parts;
      const head = JSON.parse(Buffer.from(header, 'base64url').toString());
      if (head?.alg !== 'RS256') return null;

      const verify = createVerify('RSA-SHA256');
      verify.update(`${header}.${payload}`);
      if (!verify.verify(publicKeyPem, Buffer.from(signature, 'base64url'))) return null;

      return JSON.parse(Buffer.from(payload, 'base64url').toString());
    } catch {
      return null;
    }
  }
}
