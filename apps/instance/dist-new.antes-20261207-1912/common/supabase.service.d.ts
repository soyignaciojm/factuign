import { SupabaseClient } from '@supabase/supabase-js';
export declare class SupabaseService {
    readonly client: SupabaseClient;
    constructor(client: SupabaseClient);
    paginate<T>(table: string, tenantId: string, opts: {
        page?: number;
        limit?: number;
        sort?: string;
        search?: string;
        searchFields?: string[];
    }, select?: string, extraFilters?: (q: any) => any): Promise<{
        data: T[];
        total: any;
        page: number;
        limit: number;
    }>;
    findOne<T>(table: string, id: string, tenantId: string, select?: string): Promise<T>;
    create<T>(table: string, body: Record<string, unknown>): Promise<T>;
    update<T>(table: string, id: string, tenantId: string, body: Record<string, unknown>): Promise<T>;
    remove(table: string, id: string, tenantId: string): Promise<void>;
}
