import { WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { ConfigService } from '@nestjs/config';
import { PdfService } from '../../pdf/pdf.service';
export declare class PdfProcessor extends WorkerHost {
    private pdf;
    private config;
    private readonly logger;
    constructor(pdf: PdfService, config: ConfigService);
    process(job: Job<{
        invoiceId: string;
        tenantId: string;
    }>): Promise<void>;
}
