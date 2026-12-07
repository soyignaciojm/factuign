import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
export declare class PdfService {
    private config;
    private sb;
    private readonly logger;
    constructor(config: ConfigService, sb: SupabaseClient);
    private getCustomTemplate;
    generateAndStore(invoice: any, tenant: any): Promise<string>;
    getSignedUrl(storagePath: string, expiresIn?: number): Promise<string>;
    private renderPdf;
    private renderTemplate;
    private buildHtml;
    private fmt;
}
