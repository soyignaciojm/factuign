import { WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
export declare class WebhookProcessor extends WorkerHost {
    private readonly logger;
    process(job: Job<{
        source: string;
        payload: any;
        tenantId: string;
    }>): Promise<void>;
}
