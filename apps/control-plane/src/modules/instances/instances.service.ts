import { Injectable, Inject, NotFoundException } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { CP_SUPABASE } from '../../config/supabase';
import { LicensesService } from '../licenses/licenses.service';

@Injectable()
export class InstancesService {
  constructor(
    @Inject(CP_SUPABASE) private sb: SupabaseClient,
    private licenses: LicensesService,
  ) {}

  async list(query: any) {
    const page  = parseInt(query.page ?? '1');
    const limit = Math.min(parseInt(query.limit ?? '20'), 100);
    const from  = (page - 1) * limit;

    const { data, error, count } = await this.sb
      .from('cp_instances')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, from + limit - 1);

    if (error) throw new Error(error.message);
    return { data: data ?? [], total: count ?? 0, page, limit };
  }

  async get(id: string) {
    const { data, error } = await this.sb.from('cp_instances').select('*').eq('id', id).single();
    if (error || !data) throw new NotFoundException('Instance not found');
    return data;
  }

  async create(dto: any) {
    const { data, error } = await this.sb.from('cp_instances')
      .insert({ ...dto, status: 'trial' }).select().single();
    if (error) throw new Error(error.message);
    return data;
  }

  async update(id: string, dto: any) {
    const { data, error } = await this.sb.from('cp_instances')
      .update({ ...dto, updated_at: new Date().toISOString() })
      .eq('id', id).select().single();
    if (error || !data) throw new NotFoundException('Instance not found');
    return data;
  }

  async forceRenewLicense(id: string, months: number) {
    const key = await this.licenses.renewLicense(id, months);
    return { license_key: key };
  }

  async forceSuspend(id: string) {
    await this.licenses.suspend(id);
    return { ok: true };
  }

  async getStats() {
    const [activeRes, suspendedRes, revenueRes] = await Promise.all([
      this.sb.from('cp_instances').select('id', { count: 'exact' }).eq('status', 'active'),
      this.sb.from('cp_instances').select('id', { count: 'exact' }).eq('status', 'suspended'),
      this.sb.from('cp_stripe_events').select('id', { count: 'exact' }).eq('event_type', 'invoice.paid'),
    ]);
    return {
      active:    activeRes.count ?? 0,
      suspended: suspendedRes.count ?? 0,
      total_payments: revenueRes.count ?? 0,
    };
  }
}
