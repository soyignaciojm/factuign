export declare class CreateClientDto {
    name: string;
    email: string;
    phone_whatsapp?: string;
    company?: string;
    nif_cif?: string;
    address?: string;
    city?: string;
    postal_code?: string;
    country?: string;
    custom_data?: Record<string, unknown>;
}
declare const UpdateClientDto_base: import("@nestjs/mapped-types").MappedType<Partial<CreateClientDto>>;
export declare class UpdateClientDto extends UpdateClientDto_base {
}
export {};
