import { Injectable, Inject, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { createSign } from 'crypto';
import { CP_SUPABASE } from '../../config/supabase';

@Injectable()
export class LicensesService {
  private readonly logger = new Logger(LicensesService.name);

  constructor(
    private config: ConfigService,
    @Inject(CP_SUPABASE) private sb: SupabaseClient,
  ) {}

  /** Genera un JWT RS256 firmado con los datos de la licencia */
  issueLicense(instance: any, validUntil: Date): string {
    const privateKeyPem = this.config.get<string>('LICENSE_PRIVATE_KEY', '').replace(/\\n/g, '\n');
    if (!privateKeyPem) throw new BadRequestException('LICENSE_PRIVATE_KEY not configured');

    const payload = {
      instance_id:  instance.id,
      tenant_name:  instance.name,
      plan:         instance.plan,
      valid_until:  validUntil.toISOString(),
      issued_at:    new Date().toISOString(),
    };

    const header  = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const body    = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const data    = `${header}.${body}`;

    const sign = createSign('RSA-SHA256');
    sign.update(data);
    const sig = sign.sign(privateKeyPem, 'base64url');

    return `${data}.${sig}`;
  }

  /** Emite o renueva la licencia de una instancia */
  async renewLicense(instanceId: string, months = 1): Promise<string> {
    const { data: instance, error } = await this.sb
      .from('cp_instances').select('*').eq('id', instanceId).single();
    if (error || !instance) throw new NotFoundException('Instance not found');

    const validUntil = new Date();
    validUntil.setMonth(validUntil.getMonth() + months);

    const licenseKey = this.issueLicense(instance, validUntil);

    await this.sb.from('cp_instances').update({
      license_key:         licenseKey,
      license_issued_at:   new Date().toISOString(),
      license_valid_until: validUntil.toISOString(),
      updated_at:          new Date().toISOString(),
    }).eq('id', instanceId);

    this.logger.log(`License issued for ${instance.name} until ${validUntil.toISOString()}`);
    return licenseKey;
  }

  /** Suspende una instancia (impago) */
  async suspend(instanceId: string): Promise<void> {
    await this.sb.from('cp_instances')
      .update({ status: 'suspended', updated_at: new Date().toISOString() })
      .eq('id', instanceId);
    this.logger.warn(`Instance ${instanceId} suspended`);
  }

  /** Reactiva una instancia (pago exitoso) */
  async reactivate(instanceId: string, months = 1): Promise<string> {
    await this.sb.from('cp_instances')
      .update({ status: 'active', updated_at: new Date().toISOString() })
      .eq('id', instanceId);
    return this.renewLicense(instanceId, months);
  }

  /** Endpoint que las instancias llaman para verificar su licencia */
  async verify(licenseKey: string, instanceId: string, ip?: string) {
    const { data: instance } = await this.sb
      .from('cp_instances').select('id,status,license_valid_until')
      .eq('id', instanceId).single();

    if (!instance) return { status: 'invalid', reason: 'instance_not_found' };
    if (instance.status === 'suspended') return { status: 'revoked', reason: 'payment_failed' };
    if (instance.status === 'cancelled') return { status: 'revoked', reason: 'cancelled' };

    const validUntil = new Date(instance.license_valid_until);
    const expired    = validUntil < new Date();
    const status     = expired ? 'expired' : 'valid';

    // Registrar verificación
    await this.sb.from('cp_license_verifications').insert({
      instance_id: instanceId,
      ip_address:  ip,
      status,
    });

    return { status, valid_until: instance.license_valid_until };
  }

  /** Devuelve la clave pública para que las instancias verifiquen firmas localmente */
  getPublicKey(): string {
    return this.config.get<string>('LICENSE_PUBLIC_KEY', '').replace(/\\n/g, '\n');
  }
}
