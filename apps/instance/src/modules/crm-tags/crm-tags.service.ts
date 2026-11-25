import { Injectable, Inject, BadRequestException, NotFoundException } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { CreateTagDto } from './dto/tag.dto';

@Injectable()
export class CrmTagsService {
  constructor(@Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient) {}

  async list(tenantId: string) {
    const { data, error } = await this.sb
      .from('crm_tags').select('*').eq('tenant_id', tenantId).order('name');
    if (error) throw new BadRequestException(error.message);
    return data ?? [];
  }

  async create(tenantId: string, dto: CreateTagDto) {
    const { data, error } = await this.sb
      .from('crm_tags').insert({ tenant_id: tenantId, name: dto.name, color: dto.color ?? '#6366f1' })
      .select().single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async remove(tenantId: string, id: string) {
    const { error } = await this.sb.from('crm_tags').delete().eq('id', id).eq('tenant_id', tenantId);
    if (error) throw new BadRequestException(error.message);
  }

  /** Reemplaza el set completo de tags de un cliente. */
  async setClientTags(tenantId: string, clientId: string, tagIds: string[]) {
    const { data: client } = await this.sb
      .from('clients').select('id').eq('id', clientId).eq('tenant_id', tenantId).single();
    if (!client) throw new NotFoundException(`client #${clientId} not found`);

    await this.sb.from('crm_client_tags').delete().eq('client_id', clientId);
    if (tagIds.length > 0) {
      const { error } = await this.sb
        .from('crm_client_tags').insert(tagIds.map(tag_id => ({ client_id: clientId, tag_id })));
      if (error) throw new BadRequestException(error.message);
    }
    return this.getClientTags(clientId);
  }

  async getClientTags(clientId: string) {
    const { data, error } = await this.sb
      .from('crm_client_tags').select('tag:crm_tags(*)').eq('client_id', clientId);
    if (error) throw new BadRequestException(error.message);
    return (data ?? []).map((row: any) => row.tag);
  }
}
