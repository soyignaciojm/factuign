export declare class CreateTemplateDto {
    name: string;
    type: 'invoice' | 'quote';
    html_content?: string;
    ycloud_name?: string;
    logo_url?: string;
    colors?: Record<string, string>;
    variables?: {
        key: string;
        label: string;
        required?: boolean;
    }[];
    is_default?: boolean;
}
declare const UpdateTemplateDto_base: import("@nestjs/mapped-types").MappedType<Partial<CreateTemplateDto>>;
export declare class UpdateTemplateDto extends UpdateTemplateDto_base {
}
export {};
