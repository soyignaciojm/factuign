import { SupabaseClient } from '@supabase/supabase-js';
export declare class DashboardService {
    private sb;
    constructor(sb: SupabaseClient);
    overview(tenantId: string): Promise<{
        revenue_this_month: number;
        revenue_received: number;
        invoices_pending: number;
        invoices_overdue: number;
        invoices_total: number;
        conversion_rate: number;
    }>;
    revenue(tenantId: string): Promise<{
        month: string;
        amount: number;
    }[]>;
}
