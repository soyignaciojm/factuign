import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createVerify } from 'crypto';
import axios from 'axios';

export type LicenseStatus = 'valid' | 'grace' | 'expired' | 'unconfigured';

interface LicensePayload {
  instance_id: string;
  tenant_name: string;
  plan:         string;
  valid_until:  string; // ISO
  issued_at:    string;
}

@Injectable()
export class LicenseService implements OnModuleInit {
  private readonly logger  = new Logger(LicenseService.name);
  private status: LicenseStatus = 'unconfigured';
  private payload: LicensePayload | null = null;
  private lastCheck: Date | null = null;
  private checkInterval: ReturnType<typeof setInterval> | null = null;

  constructor(private config: ConfigService) {}

  async onModuleInit() {
    await this.checkLicense();

    const intervalH = this.config.get<number>('LICENSE_CHECK_INTERVAL_H', 24);
    this.checkInterval = setInterval(
      () => this.checkLicense(),
      intervalH * 60 * 60 * 1000,
    );
  }

  /** Verifica la licencia: primero localmente (JWT RS256), luego contra el control-plane */
  async checkLicense(): Promise<LicenseStatus> {
    const licenseKey  = this.config.get<string>('LICENSE_KEY', '');
    const publicKey   = this.config.get<string>('LICENSE_PUBLIC_KEY', '').replace(/\\n/g, '\n');
    const cpUrl       = this.config.get<string>('CONTROL_PLANE_URL', '');
    const graceH      = this.config.get<number>('LICENSE_GRACE_PERIOD_H', 72);

    if (!licenseKey || !publicKey) {
      this.status = 'unconfigured';
      this.logger.warn('License not configured — running in unconfigured mode');
      return this.status;
    }

    // 1. Verificar firma RS256 localmente (funciona sin conexión)
    const decoded = this.verifyJwt(licenseKey, publicKey);
    if (!decoded) {
      this.logger.error('License signature invalid');
      this.status = 'expired';
      return this.status;
    }
    this.payload = decoded;

    // 2. Comprobar fecha de expiración
    const validUntil = new Date(decoded.valid_until);
    const now        = new Date();
    const diffH      = (validUntil.getTime() - now.getTime()) / (1000 * 60 * 60);

    if (diffH <= 0) {
      // Vencida — verificar si estamos en periodo de gracia (última verificación online exitosa)
      const graceCutoff = this.lastCheck
        ? new Date(this.lastCheck.getTime() + graceH * 60 * 60 * 1000)
        : null;
      this.status = (graceCutoff && now < graceCutoff) ? 'grace' : 'expired';
      this.logger.warn(`License expired (${diffH.toFixed(1)}h) — status: ${this.status}`);
      return this.status;
    }

    // 3. Verificación online opcional (no falla si no hay conexión)
    if (cpUrl) {
      try {
        const res = await axios.post(
          `${cpUrl}/api/licenses/verify`,
          { license_key: licenseKey },
          { timeout: 8000, headers: { 'X-Instance-Id': decoded.instance_id } },
        );
        if (res.data?.status === 'revoked') {
          this.status = 'expired';
          this.logger.error('License revoked by control-plane');
          return this.status;
        }
        this.lastCheck = new Date(); // Actualizar última verificación exitosa
      } catch {
        // Sin conexión al control-plane — seguir con verificación local
        this.logger.warn('Control-plane unreachable — using local license check');
      }
    }

    this.status = 'valid';
    this.logger.log(`License valid until ${decoded.valid_until} (plan: ${decoded.plan})`);
    return this.status;
  }

  getStatus(): LicenseStatus  { return this.status; }
  getPayload(): LicensePayload | null { return this.payload; }
  isBlocked(): boolean        { return this.status === 'expired'; }

  /** Verifica firma RS256 y extrae el payload del JWT */
  private verifyJwt(token: string, publicKeyPem: string): LicensePayload | null {
    try {
      const parts = token.split('.');
      if (parts.length !== 3) return null;

      const [header, payload, signature] = parts;
      const data = `${header}.${payload}`;
      const sig  = Buffer.from(signature, 'base64url');

      const verify = createVerify('RSA-SHA256');
      verify.update(data);
      if (!verify.verify(publicKeyPem, sig)) return null;

      return JSON.parse(Buffer.from(payload, 'base64url').toString());
    } catch {
      return null;
    }
  }
}
