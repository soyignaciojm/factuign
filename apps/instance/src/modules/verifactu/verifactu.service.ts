import { Injectable, Inject } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { verifactuSettings } from './fiscal.util';
import { verifyChain } from './registro';
import { SISTEMA } from './sistema';

@Injectable()
export class VerifactuService {
  constructor(@Inject(SUPABASE_ADMIN) private client: SupabaseClient) {}

  /** Estado de Veri*factu en la instalación: si está activo, cuántos registros hay y si la cadena está íntegra. */
  async status(tenantId: string) {
    const { data: tenant } = await this.client.from('tenants').select('verifactu').eq('id', tenantId).single();
    const records = await this.allRecords(tenantId);
    const pending = records.filter(r => r.status === 'pending').length;
    const rejected = records.filter(r => r.status === 'rejected').length;
    return {
      ...verifactuSettings(tenant), system: { name: SISTEMA.name, version: SISTEMA.version },
      records: records.length, pending, rejected, chain: verifyChain(records),
    };
  }

  /** Todos los registros de la cadena, en orden (de mil en mil: el límite de una consulta). */
  private async allRecords(tenantId: string): Promise<any[]> {
    const out: any[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await this.client.from('verifactu_records')
        .select('seq,kind,emitter_nif,invoice_number,invoice_date,invoice_kind,tax_total,total,prev_huella,huella,generated_at,status')
        .eq('tenant_id', tenantId).order('seq', { ascending: true }).range(from, from + 999);
      if (error) throw new Error(error.message);
      out.push(...(data ?? []));
      if ((data ?? []).length < 1000) return out;
    }
  }
}
