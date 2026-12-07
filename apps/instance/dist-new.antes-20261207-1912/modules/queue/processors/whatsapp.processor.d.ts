import { WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { ConfigService } from '@nestjs/config';
export declare class WhatsappProcessor extends WorkerHost {
    private config;
    private readonly logger;
    constructor(config: ConfigService);
    process(job: Job<{
        phone: string;
        message: string;
        pdfUrl?: string;
        templateName?: string;
        templateParams?: string[];
    }>): Promise<void>;
}
