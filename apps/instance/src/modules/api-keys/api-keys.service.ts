import { Injectable, Inject, BadRequestException, NotFoundException } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { generateApiKey, normalizeScopes } from './api-keys.util';

@Injectable()
export class ApiKeysService {
  constructor(@Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient) {}

  async list(tenantId: string) {
    const { data, error } = await this.sb.from('api_keys')
      .select('id, name, key_prefix, scopes, last_used_at, expires_at, revoked_at, created_at')
      .eq('tenant_id', tenantId).order('created_at', { ascending: false });
    if (error) throw new BadRequestException(error.message);
    return data ?? [];
  }

  /** Crea una key nueva — el plaintext solo se devuelve en esta respuesta, nunca más. */
  async create(tenantId: string, name: string, scopes: string[]) {
    const { plaintext, hash, prefix } = generateApiKey();
    const { data, error } = await this.sb.from('api_keys').insert({
      tenant_id: tenantId, name, key_prefix: prefix, key_hash: hash, scopes: normalizeScopes(scopes),
    }).select('id, name, key_prefix, scopes, created_at').single();
    if (error) throw new BadRequestException(error.message);
    return { ...data, plaintext };
  }

  async revoke(tenantId: string, id: string) {
    const { data, error } = await this.sb.from('api_keys')
      .update({ revoked_at: new Date().toISOString() }).eq('id', id).eq('tenant_id', tenantId).select().single();
    if (error) throw new BadRequestException(error.message);
    if (!data) throw new NotFoundException(`api key #${id} not found`);
    return { ok: true };
  }
}
