import { PortalService } from './portal.service';
export declare class PortalController {
    private svc;
    constructor(svc: PortalService);
    getInvoice(id: string): Promise<{
        invoice: {
            error: true;
        } & "Received a generic string";
        company: ({
            error: true;
        } & "Received a generic string") | null;
    }>;
    payInvoice(id: string): Promise<{
        client_secret: string | null;
        publishable_key: any;
        phase: string;
        phase_amount: number;
        phase_label: string;
        is_split: boolean;
    }>;
    invoiceStatus(id: string): Promise<{
        status: any;
        invoice_number: any;
        total: any;
        currency: any;
    } | null>;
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
    getClientInvoicePdf(clientId: string, invoiceId: string): Promise<{
        url: string;
    }>;
    payClientInvoice(clientId: string, invoiceId: string): Promise<{
        client_secret: string | null;
        publishable_key: any;
        phase: string;
        phase_amount: number;
        phase_label: string;
        is_split: boolean;
    }>;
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
    getQuotePdf(clientId: string, quoteId: string): Promise<{
        url: string;
    }>;
    acceptQuote(req: any, clientId: string, quoteId: string): Promise<{
        accepted: boolean;
        invoice_number: any;
        accepted_at: string;
        accepted_by: any;
        accepted_ip: string;
    }>;
}
