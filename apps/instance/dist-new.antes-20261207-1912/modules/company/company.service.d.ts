import { SupabaseClient } from '@supabase/supabase-js';
import { UpdateCompanyDto } from './dto/update-company.dto';
export declare class CompanyService {
    private sb;
    constructor(sb: SupabaseClient);
    get(tenantId: string): Promise<any>;
    update(tenantId: string, dto: UpdateCompanyDto): Promise<any>;
    getSequences(tenantId: string): Promise<{
        year: number;
        invoice_next: number;
        quote_next: number;
        credit_note_next: number;
        credit_note_prefix: string;
    }>;
    setSequences(tenantId: string, dto: {
        invoice_next?: number;
        quote_next?: number;
    }): Promise<{
        year: number;
        invoice_next: number;
        quote_next: number;
        credit_note_next: number;
        credit_note_prefix: string;
    }>;
}
