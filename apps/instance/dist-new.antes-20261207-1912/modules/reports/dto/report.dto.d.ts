export declare class AnalyzeTranscriptionDto {
    transcription: string;
    client_id?: string;
    project_id?: string;
    hourly_rate?: number;
}
export declare class CreateReportDto {
    transcription: string;
    client_id?: string;
    project_id?: string;
    hourly_rate?: number;
    ai_summary?: string;
    ai_scope?: string;
    ai_deliverables?: string[];
    ai_complexity?: string;
    ai_complexity_reason?: string;
    estimated_hours?: number;
    work_sections?: object[];
    estimated_cost?: number;
}
declare const UpdateReportDto_base: import("@nestjs/mapped-types").MappedType<Partial<CreateReportDto>>;
export declare class UpdateReportDto extends UpdateReportDto_base {
}
export {};
