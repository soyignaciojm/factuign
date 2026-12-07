import { CompanyService } from './company.service';
import { UpdateCompanyDto } from './dto/update-company.dto';
import type { AuthUser } from '../auth/types';
export declare class CompanyController {
    private svc;
    constructor(svc: CompanyService);
    get(u: AuthUser): Promise<any>;
    update(u: AuthUser, dto: UpdateCompanyDto): Promise<any>;
    getSequences(u: AuthUser): Promise<{
        year: number;
        invoice_next: number;
        quote_next: number;
        credit_note_next: number;
        credit_note_prefix: string;
    }>;
    setSequences(u: AuthUser, dto: {
        invoice_next?: number;
        quote_next?: number;
    }): Promise<{
        year: number;
        invoice_next: number;
        quote_next: number;
        credit_note_next: number;
        credit_note_prefix: string;
    }>;
}
