import { SupabaseClient } from '@supabase/supabase-js';
import { ReportsService } from './reports.service';
import { ReportPdfService } from './report-pdf.service';
import { AnalyzeTranscriptionDto, CreateReportDto, UpdateReportDto } from './dto/report.dto';
import type { AuthUser } from '../auth/types';
export declare class ReportsController {
    private svc;
    private pdf;
    private client;
    constructor(svc: ReportsService, pdf: ReportPdfService, client: SupabaseClient);
    analyze(u: AuthUser, dto: AnalyzeTranscriptionDto): Promise<any>;
    generateQuestions(u: AuthUser, body: {
        transcription: string;
        client_id?: string;
    }): Promise<{
        questions: string[];
    }>;
    executivePdf(u: AuthUser, body: any): Promise<{
        data: string;
        mimeType: string;
        filename: string;
    }>;
    list(u: AuthUser, q: any): Promise<{
        data: unknown[];
        total: any;
        page: number;
        limit: number;
    }>;
    get(u: AuthUser, id: string): Promise<unknown>;
    create(u: AuthUser, dto: CreateReportDto): Promise<unknown>;
    update(u: AuthUser, id: string, dto: UpdateReportDto): Promise<unknown>;
    convert(u: AuthUser, id: string): Promise<any>;
    remove(u: AuthUser, id: string): Promise<void>;
}
