export declare class UpdateCompanyDto {
    name?: string;
    logo_url?: string;
    nif_cif?: string;
    business_address?: string;
    phone?: string;
    email?: string;
    bank_info?: Record<string, string>;
    primary_color?: string;
    secondary_color?: string;
    invoice_prefix?: string;
    quote_prefix?: string;
    currency?: string;
    tax_rate?: number;
    payment_terms?: number;
    footer_text?: string;
    pdf_template?: string;
}
