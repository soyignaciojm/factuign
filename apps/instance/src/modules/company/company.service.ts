import { Injectable, Inject, NotFoundException } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { UpdateCompanyDto } from './dto/update-company.dto';

@Injectable()
export class CompanyService {
  constructor(@Inject(SUPABASE_ADMIN) private sb: SupabaseClient) {}

  async get(tenantId: string) {
    const { data, error } = await this.sb.from('tenants').select('*').eq('id', tenantId).single();
    if (error || !data) throw new NotFoundException('Tenant not found');
    return data;
  }

  async update(tenantId: string, dto: UpdateCompanyDto) {
    const { data, error } = await this.sb.from('tenants')
      .update({ ...dto, updated_at: new Date().toISOString() })
      .eq('id', tenantId).select().single();
    if (error || !data) throw new NotFoundException('Tenant not found');
    return data;
  }

  async getSequences(tenantId: string) {
    const year = new Date().getFullYear();
    const { data } = await this.sb.from('invoice_sequences')
      .select('type, last_number')
      .eq('tenant_id', tenantId)
      .eq('year', year);

    const map: Record<string, number> = {};
    for (const row of data ?? []) map[row.type] = row.last_number;

    // Contador de rectificativas: se calcula desde la tabla invoices (serie propia)
    const rectPrefix = process.env.CREDIT_NOTE_PREFIX || 'R';
    const { count: rectCount } = await this.sb
      .from('invoices')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .like('invoice_number', `${rectPrefix}-${year}-%`);

    return {
      year,
      invoice_next:      (map['invoice'] ?? 0) + 1,
      quote_next:        (map['quote']   ?? 0) + 1,
      credit_note_next:  (rectCount ?? 0) + 1,
      credit_note_prefix: rectPrefix,
    };
  }

  async setSequences(tenantId: string, dto: { invoice_next?: number; quote_next?: number }) {
    const year = new Date().getFullYear();
    if (dto.invoice_next !== undefined) {
      const last = Math.max(0, dto.invoice_next - 1);
      await this.sb.from('invoice_sequences').upsert(
        { tenant_id: tenantId, type: 'invoice', year, last_number: last },
        { onConflict: 'tenant_id,type,year' },
      );
    }
    if (dto.quote_next !== undefined) {
      const last = Math.max(0, dto.quote_next - 1);
      await this.sb.from('invoice_sequences').upsert(
        { tenant_id: tenantId, type: 'quote', year, last_number: last },
        { onConflict: 'tenant_id,type,year' },
      );
    }
    return this.getSequences(tenantId);
  }
}
