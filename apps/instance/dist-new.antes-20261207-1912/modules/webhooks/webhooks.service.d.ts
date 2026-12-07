import { ConfigService } from '@nestjs/config';
import { PaymentsService } from '../payments/payments.service';
import { SupabaseService } from '../../common/supabase.service';
export declare class WebhooksService {
    private config;
    private payments;
    private sb;
    private readonly logger;
    constructor(config: ConfigService, payments: PaymentsService, sb: SupabaseService);
    handleStripe(rawBody: Buffer, signature: string, tenantId: string): Promise<void>;
    private logWebhook;
    getWebhookLogs(tenantId: string, query: any): Promise<{
        data: unknown[];
        total: any;
        page: number;
        limit: number;
    }>;
}
