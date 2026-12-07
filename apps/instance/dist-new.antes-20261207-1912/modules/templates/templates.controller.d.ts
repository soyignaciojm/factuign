import { TemplatesService } from './templates.service';
import { CreateTemplateDto, UpdateTemplateDto } from './dto/template.dto';
import type { AuthUser } from '../auth/types';
export declare class TemplatesController {
    private svc;
    constructor(svc: TemplatesService);
    list(u: AuthUser, q: any): Promise<{
        data: unknown[];
        total: any;
        page: number;
        limit: number;
    }>;
    variables(): {
        key: string;
        label: string;
        required: boolean;
    }[];
    ycloud(): Promise<any>;
    get(u: AuthUser, id: string): Promise<unknown>;
    create(u: AuthUser, dto: CreateTemplateDto): Promise<unknown>;
    update(u: AuthUser, id: string, dto: UpdateTemplateDto): Promise<unknown>;
    remove(u: AuthUser, id: string): Promise<void>;
}
