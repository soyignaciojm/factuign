import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseService } from '../../common/supabase.service';
import { CreateInvoiceDto, UpdateInvoiceDto, UpdateInvoiceStatusDto } from './dto/invoice.dto';
import { NotificationsService } from '../notifications/notifications.service';
export declare class InvoicesService {
    private sb;
    private client;
    private config;
    private notifications;
    private readonly logger;
    constructor(sb: SupabaseService, client: SupabaseClient, config: ConfigService, notifications: NotificationsService);
    private createStripePaymentLink;
    private calcTotals;
    private nextNumber;
    list(tenantId: string, q: any): Promise<{
        data: unknown[];
        total: any;
        page: number;
        limit: number;
    }>;
    get(tenantId: string, id: string): Promise<unknown>;
    create(tenantId: string, dto: CreateInvoiceDto): Promise<any>;
    update(tenantId: string, id: string, dto: UpdateInvoiceDto): Promise<any>;
    updateStatus(tenantId: string, id: string, dto: UpdateInvoiceStatusDto): Promise<any>;
    convertToInvoice(tenantId: string, quoteId: string): Promise<any>;
    createCreditNote(tenantId: string, originalId: string): Promise<any>;
    remove(tenantId: string, id: string): Promise<void>;
    generatePdf(tenantId: string, id: string, pdfService: any): Promise<string>;
}
