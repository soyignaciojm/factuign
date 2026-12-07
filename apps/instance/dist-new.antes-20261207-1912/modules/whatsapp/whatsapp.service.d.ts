import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseService } from '../../common/supabase.service';
import { PdfService } from '../pdf/pdf.service';
import { SendInvoiceWhatsappDto } from './dto/send-whatsapp.dto';
export declare class WhatsappService {
    private config;
    private sb;
    private pdf;
    private client;
    private readonly logger;
    private readonly BASE;
    constructor(config: ConfigService, sb: SupabaseService, pdf: PdfService, client: SupabaseClient);
    private headers;
    sendInvoice(tenantId: string, dto: SendInvoiceWhatsappDto): Promise<{
        success: boolean;
        message_id: string | null;
        phone: any;
    }>;
    private sendTemplate;
    listTemplates(): Promise<any>;
    handleStatusCallback(payload: any): Promise<void>;
    private fmt;
}
