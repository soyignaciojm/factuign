import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
export declare class SystemeService {
    private config;
    private client;
    private readonly logger;
    constructor(config: ConfigService, client: SupabaseClient);
    verifySignature(rawBody: string, signature: string): boolean;
    handleNewLead(tenantId: string, payload: any): Promise<void>;
}
