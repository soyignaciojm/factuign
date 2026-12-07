import { ProjectsService } from './projects.service';
import { CreateProjectDto, UpdateProjectDto } from './dto/project.dto';
import type { AuthUser } from '../auth/types';
export declare class ProjectsController {
    private svc;
    constructor(svc: ProjectsService);
    list(u: AuthUser, q: any): Promise<{
        data: unknown[];
        total: any;
        page: number;
        limit: number;
    }>;
    get(u: AuthUser, id: string): Promise<unknown>;
    create(u: AuthUser, dto: CreateProjectDto): Promise<unknown>;
    update(u: AuthUser, id: string, dto: UpdateProjectDto): Promise<unknown>;
    remove(u: AuthUser, id: string): Promise<void>;
}
