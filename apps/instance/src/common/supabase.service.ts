import { Injectable, Inject, NotFoundException, BadRequestException } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../config/supabase.provider';

@Injectable()
export class SupabaseService {
  constructor(@Inject(SUPABASE_ADMIN) public readonly client: SupabaseClient) {}

  async paginate<T>(
    table: string,
    tenantId: string,
    opts: { page?: number; limit?: number; sort?: string; search?: string; searchFields?: string[] },
    select = '*',
    extraFilters?: (q: any) => any,
  ) {
    const page  = opts.page  ?? 1;
    const limit = Math.min(opts.limit ?? 20, 100);
    const [sortField, sortDir] = (opts.sort ?? 'created_at:desc').split(':');
    const from = (page - 1) * limit;

    let q = this.client
      .from(table)
      .select(select, { count: 'exact' })
      .eq('tenant_id', tenantId)
      .order(sortField ?? 'created_at', { ascending: sortDir !== 'desc' });

    if (opts.search && opts.searchFields?.length) {
      q = (q as any).or(opts.searchFields.map(f => `${f}.ilike.%${opts.search}%`).join(','));
    }
    if (extraFilters) q = extraFilters(q);
    const qFinal = (q as any).range(from, from + limit - 1);
    const { data, error, count } = await qFinal;
    if (error) throw new BadRequestException(error.message);
    return { data: (data ?? []) as T[], total: count ?? 0, page, limit };
  }

  async findOne<T>(table: string, id: string, tenantId: string, select = '*'): Promise<T> {
    const { data, error } = await this.client
      .from(table).select(select).eq('id', id).eq('tenant_id', tenantId).single();
    if (error || !data) throw new NotFoundException(`${table} #${id} not found`);
    return data as T;
  }

  async create<T>(table: string, body: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client.from(table).insert(body).select().single();
    if (error) throw new BadRequestException(error.message);
    return data as T;
  }

  async update<T>(table: string, id: string, tenantId: string, body: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client
      .from(table).update({ ...body, updated_at: new Date().toISOString() })
      .eq('id', id).eq('tenant_id', tenantId).select().single();
    if (error) throw new BadRequestException(error.message);
    if (!data) throw new NotFoundException(`${table} #${id} not found`);
    return data as T;
  }

  async remove(table: string, id: string, tenantId: string): Promise<void> {
    const { error } = await this.client.from(table).delete()
      .eq('id', id).eq('tenant_id', tenantId);
    if (error) throw new BadRequestException(error.message);
  }
}
