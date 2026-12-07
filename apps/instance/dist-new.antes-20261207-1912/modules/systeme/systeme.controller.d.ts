import { SystemeService } from './systeme.service';
export declare class SystemeController {
    private svc;
    constructor(svc: SystemeService);
    systemeWebhook(req: any, res: any, signature: string, tenantId: string): Promise<void>;
}
