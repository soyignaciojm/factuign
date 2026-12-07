import { WebhooksService } from './webhooks.service';
import type { AuthUser } from '../auth/types';
export declare class WebhooksController {
    private svc;
    constructor(svc: WebhooksService);
    stripeWebhook(req: any, res: any, sig: string, tenantId: string): Promise<void>;
    getLogs(u: AuthUser, q: any): Promise<{
        data: unknown[];
        total: any;
        page: number;
        limit: number;
    }>;
}
