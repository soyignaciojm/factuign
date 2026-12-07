import { ClientsService } from './clients.service';
import { CreateClientDto, UpdateClientDto } from './dto/client.dto';
import type { AuthUser } from '../auth/types';
export declare class ClientsController {
    private svc;
    constructor(svc: ClientsService);
    list(u: AuthUser, q: any): Promise<{
        data: unknown[];
        total: any;
        page: number;
        limit: number;
    }>;
    get(u: AuthUser, id: string): Promise<unknown>;
    create(u: AuthUser, dto: CreateClientDto): Promise<unknown>;
    update(u: AuthUser, id: string, dto: UpdateClientDto): Promise<unknown>;
    remove(u: AuthUser, id: string): Promise<void>;
}
