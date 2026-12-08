import { Injectable, Inject, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { randomUUID as uuid } from 'crypto';

@Injectable()
export class SystemeService {
  private readonly logger = new Logger(SystemeService.name);

  constructor(
    private config: ConfigService,
    @Inject(SUPABASE_ADMIN) private client: SupabaseClient,
  ) {}

  /** Valida la firma HMAC-SHA256 del webhook de Systeme.io */
  verifySignature(rawBody: string, signature: string): boolean {
    const secret = process.env.SYSTEME_IO_WEBHOOK_SECRET || this.config.get<string>('SYSTEME_IO_WEBHOOK_SECRET');
    // Sin secreto no se puede saber quién llama: no se acepta nada (antes se aceptaba todo).
    if (!secret || !signature) return false;
    try {
      const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
      const got = Buffer.from(String(signature).trim().toLowerCase().replace(/^sha256=/, ''));
      return got.length === expected.length && timingSafeEqual(Buffer.from(expected), got);
    } catch { return false; }
  }

  /** Procesa un nuevo lead de Systeme.io */
  async handleNewLead(tenantId: string, payload: any): Promise<void> {
    const lead = payload.lead ?? payload.contact ?? payload;
    const email = lead.email;

    if (!email || !tenantId) {
      this.logger.warn(`Systeme.io webhook: missing email or tenantId`);
      return;
    }

    // Deduplicar por email
    const { data: existing } = await this.client
      .from('clients').select('id').eq('tenant_id', tenantId).eq('email', email).maybeSingle();

    let clientId: string;

    if (existing) {
      clientId = existing.id;
      this.logger.log(`Systeme.io: lead duplicado, cliente existente ${clientId}`);
    } else {
      // Crear cliente
      const { data: newClient, error } = await this.client.from('clients').insert({
        tenant_id:       tenantId,
        name:            lead.name ?? lead.first_name ?? email,
        email,
        phone_whatsapp:  lead.phone ?? lead.phone_number ?? null,
        company:         lead.company ?? lead.custom_fields?.empresa ?? null,
        source:          'systeme_io',
        systeme_io_id:   String(lead.id ?? ''),
      }).select('id').single();

      if (error) {
        this.logger.error(`Systeme.io: error creando cliente — ${error.message}`);
        return;
      }
      clientId = newClient!.id;
      this.logger.log(`Systeme.io: cliente creado ${clientId} (${email})`);
    }

    // Crear proyecto automático
    const projectName = `${lead.name ?? email} — ${lead.product ?? lead.funnel ?? 'Systeme.io'}`;
    const { error: projErr } = await this.client.from('projects').insert({
      tenant_id:          tenantId,
      client_id:          clientId,
      name:               projectName,
      status:             'draft',
      source:             'systeme_io',
      systeme_io_lead_id: String(lead.id ?? ''),
      sections:           [{ id: uuid(), name: 'Propuesta inicial', amount: 0, status: 'pending' }],
    });

    if (projErr) this.logger.error(`Systeme.io: error creando proyecto — ${projErr.message}`);
    else this.logger.log(`Systeme.io: proyecto creado para ${email}`);

    // Registrar webhook log
    await this.client.from('webhook_log').insert({
      tenant_id:    tenantId,
      source:       'systeme_io',
      webhook_type: payload.event ?? 'new_lead',
      payload:      payload as any,
      is_valid_sig: true,
      status:       'success',
      processed_at: new Date().toISOString(),
    });
  }
}
