import { Injectable } from '@nestjs/common';
import { SupabaseService } from '../../common/supabase.service';
import { CreateClientDto, UpdateClientDto } from './dto/client.dto';

@Injectable()
export class ClientsService {
  constructor(private sb: SupabaseService) {}

  async list(tenantId: string, q: any) {
    const tagIds = typeof q.tags === 'string' && q.tags.length > 0 ? q.tags.split(',') : undefined;

    if (!tagIds) {
      return this.sb.paginate('clients', tenantId, { ...q, searchFields: ['name', 'email', 'company'] });
    }

    // Filtrar por tags: primero resolver qué clientes tienen alguna de las tags pedidas
    const { data: matches } = await this.sb.client
      .from('crm_client_tags').select('client_id').in('tag_id', tagIds);
    const clientIds = [...new Set((matches ?? []).map((m: any) => m.client_id))];
    if (clientIds.length === 0) return { data: [], total: 0, page: q.page ?? 1, limit: q.limit ?? 20 };

    return this.sb.paginate('clients', tenantId, { ...q, searchFields: ['name', 'email', 'company'] }, '*',
      query => query.in('id', clientIds));
  }
  get(tenantId: string, id: string) {
    return this.sb.findOne('clients', id, tenantId);
  }
  create(tenantId: string, dto: CreateClientDto) {
    return this.sb.create('clients', { ...dto, tenant_id: tenantId });
  }
  update(tenantId: string, id: string, dto: UpdateClientDto) {
    return this.sb.update('clients', id, tenantId, dto as Record<string, unknown>);
  }
  remove(tenantId: string, id: string) {
    return this.sb.remove('clients', id, tenantId);
  }
}
