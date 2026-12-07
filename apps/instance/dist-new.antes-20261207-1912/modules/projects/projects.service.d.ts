import { SupabaseService } from '../../common/supabase.service';
import { CreateProjectDto, UpdateProjectDto } from './dto/project.dto';
export declare class ProjectsService {
    private sb;
    constructor(sb: SupabaseService);
    list(tenantId: string, q: any): Promise<{
        data: unknown[];
        total: any;
        page: number;
        limit: number;
    }>;
    get(tenantId: string, id: string): Promise<unknown>;
    create(tenantId: string, dto: CreateProjectDto): Promise<unknown>;
    update(tenantId: string, id: string, dto: UpdateProjectDto): Promise<unknown>;
    remove(tenantId: string, id: string): Promise<void>;
}
