import { SupabaseService } from '../../common/supabase.service';
import { CreateClientDto, UpdateClientDto } from './dto/client.dto';
export declare class ClientsService {
    private sb;
    constructor(sb: SupabaseService);
    list(tenantId: string, q: any): Promise<{
        data: unknown[];
        total: any;
        page: number;
        limit: number;
    }>;
    get(tenantId: string, id: string): Promise<unknown>;
    create(tenantId: string, dto: CreateClientDto): Promise<unknown>;
    update(tenantId: string, id: string, dto: UpdateClientDto): Promise<unknown>;
    remove(tenantId: string, id: string): Promise<void>;
}
