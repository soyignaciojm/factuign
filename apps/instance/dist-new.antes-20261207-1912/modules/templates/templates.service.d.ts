import { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseService } from '../../common/supabase.service';
import { CreateTemplateDto, UpdateTemplateDto } from './dto/template.dto';
import { ConfigService } from '@nestjs/config';
export declare const DEFAULT_VARIABLES: {
    key: string;
    label: string;
    required: boolean;
}[];
export declare class TemplatesService {
    private sb;
    private config;
    private client;
    constructor(sb: SupabaseService, config: ConfigService, client: SupabaseClient);
    list(tenantId: string, q: any): Promise<{
        data: unknown[];
        total: any;
        page: number;
        limit: number;
    }>;
    get(tenantId: string, id: string): Promise<unknown>;
    create(tenantId: string, userId: string, dto: CreateTemplateDto): Promise<unknown>;
    update(tenantId: string, id: string, dto: UpdateTemplateDto): Promise<unknown>;
    remove(tenantId: string, id: string): Promise<void>;
    listYCloud(): Promise<any>;
    getDefaultVariables(): {
        key: string;
        label: string;
        required: boolean;
    }[];
}
