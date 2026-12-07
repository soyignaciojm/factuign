export declare class ProjectSectionDto {
    id?: string;
    name: string;
    description?: string;
    amount: number;
    due_date?: string;
    status?: string;
}
export declare class CreateProjectDto {
    client_id: string;
    name: string;
    description?: string;
    status?: string;
    currency?: string;
    sections?: ProjectSectionDto[];
    notes?: string;
}
declare const UpdateProjectDto_base: import("@nestjs/mapped-types").MappedType<Partial<CreateProjectDto>>;
export declare class UpdateProjectDto extends UpdateProjectDto_base {
}
export {};
