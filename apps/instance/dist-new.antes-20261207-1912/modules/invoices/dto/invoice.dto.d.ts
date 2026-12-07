export declare class InvoiceItemDto {
    id?: string;
    description: string;
    quantity: number;
    unit_price: number;
    tax_rate?: number;
}
export declare class CreateInvoiceDto {
    client_id: string;
    project_id?: string;
    type: 'invoice' | 'quote';
    items: InvoiceItemDto[];
    tax_rate?: number;
    discount_amount?: number;
    currency?: string;
    notes?: string;
    terms?: string;
    due_date?: string;
    template_id?: string;
    payment_link?: string;
    payment_plan?: string;
}
declare const UpdateInvoiceDto_base: import("@nestjs/mapped-types").MappedType<Partial<CreateInvoiceDto>>;
export declare class UpdateInvoiceDto extends UpdateInvoiceDto_base {
    payment_link?: string;
}
export declare class UpdateInvoiceStatusDto {
    status: string;
}
export {};
