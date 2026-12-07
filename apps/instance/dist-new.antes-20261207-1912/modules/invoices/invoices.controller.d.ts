import { InvoicesService } from './invoices.service';
import { PdfService } from '../pdf/pdf.service';
import { CreateInvoiceDto, UpdateInvoiceDto, UpdateInvoiceStatusDto } from './dto/invoice.dto';
import type { AuthUser } from '../auth/types';
export declare class InvoicesController {
    private svc;
    private pdf;
    constructor(svc: InvoicesService, pdf: PdfService);
    list(u: AuthUser, q: any): Promise<{
        data: unknown[];
        total: any;
        page: number;
        limit: number;
    }>;
    get(u: AuthUser, id: string): Promise<unknown>;
    create(u: AuthUser, dto: CreateInvoiceDto): Promise<any>;
    update(u: AuthUser, id: string, dto: UpdateInvoiceDto): Promise<any>;
    status(u: AuthUser, id: string, dto: UpdateInvoiceStatusDto): Promise<any>;
    convert(u: AuthUser, id: string): Promise<any>;
    creditNote(u: AuthUser, id: string): Promise<any>;
    remove(u: AuthUser, id: string): Promise<void>;
    getPdf(u: AuthUser, id: string): Promise<{
        url: string;
    }>;
}
