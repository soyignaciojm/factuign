import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { PdfService } from '../pdf/pdf.service';
import { NotificationsService } from '../notifications/notifications.service';
export declare class PortalService {
    private client;
    private config;
    private pdf;
    private notifications;
    private readonly logger;
    constructor(client: SupabaseClient, config: ConfigService, pdf: PdfService, notifications: NotificationsService);
    private getStripe;
    private getTenant;
    getPublicInvoice(invoiceId: string): Promise<{
        invoice: {
            error: true;
        } & "Received a generic string";
        company: ({
            error: true;
        } & "Received a generic string") | null;
    }>;
    getClientPortal(clientId: string): Promise<{
        client: {
            id: any;
            name: any;
            email: any;
            nif_cif: any;
        };
        invoices: ({
            error: true;
        } & "Received a generic string")[];
        company: ({
            error: true;
        } & "Received a generic string") | null;
    }>;
    getClientInvoice(clientId: string, invoiceId: string): Promise<{
        invoice: {
            error: true;
        } & "Received a generic string";
        company: ({
            error: true;
        } & "Received a generic string") | null;
    }>;
    getInvoicePdfUrl(clientId: string, invoiceId: string): Promise<{
        url: string;
    }>;
    createPortalPaymentIntent(invoiceId: string, clientId?: string): Promise<{
        client_secret: string | null;
        publishable_key: any;
        phase: string;
        phase_amount: number;
        phase_label: string;
        is_split: boolean;
    }>;
    getPaymentStatus(invoiceId: string): Promise<{
        status: any;
        invoice_number: any;
        total: any;
        currency: any;
    } | null>;
    getClientQuotes(clientId: string): Promise<{
        client: {
            id: any;
            name: any;
            email: any;
            nif_cif: any;
        };
        quotes: ({
            error: true;
        } & "Received a generic string")[];
        company: ({
            error: true;
        } & "Received a generic string") | null;
    }>;
    getClientQuote(clientId: string, quoteId: string): Promise<{
        quote: {
            error: true;
        } & "Received a generic string";
        company: ({
            error: true;
        } & "Received a generic string") | null;
        report: any;
    }>;
    acceptQuote(clientId: string, quoteId: string, ip: string): Promise<{
        accepted: boolean;
        invoice_number: any;
        accepted_at: string;
        accepted_by: any;
        accepted_ip: string;
    }>;
    getQuotePdfUrl(clientId: string, quoteId: string): Promise<{
        url: string;
    }>;
}
