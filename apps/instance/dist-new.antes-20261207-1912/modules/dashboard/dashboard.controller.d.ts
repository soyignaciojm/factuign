import { DashboardService } from './dashboard.service';
import type { AuthUser } from '../auth/types';
export declare class DashboardController {
    private svc;
    constructor(svc: DashboardService);
    overview(u: AuthUser): Promise<{
        revenue_this_month: number;
        revenue_received: number;
        invoices_pending: number;
        invoices_overdue: number;
        invoices_total: number;
        conversion_rate: number;
    }>;
    revenue(u: AuthUser): Promise<{
        month: string;
        amount: number;
    }[]>;
}
