import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseService } from '../../common/supabase.service';
import { AnalyzeTranscriptionDto, CreateReportDto, UpdateReportDto } from './dto/report.dto';
export declare class ReportsService {
    private sb;
    private client;
    private config;
    private readonly logger;
    constructor(sb: SupabaseService, client: SupabaseClient, config: ConfigService);
    analyze(tenantId: string, dto: AnalyzeTranscriptionDto): Promise<any>;
    generateQuestions(tenantId: string, dto: {
        transcription: string;
        client_id?: string;
    }): Promise<{
        questions: string[];
    }>;
    list(tenantId: string, q: any): Promise<{
        data: unknown[];
        total: any;
        page: number;
        limit: number;
    }>;
    get(tenantId: string, id: string): Promise<unknown>;
    create(tenantId: string, dto: CreateReportDto): Promise<unknown>;
    update(tenantId: string, id: string, dto: UpdateReportDto): Promise<unknown>;
    convertToQuote(tenantId: string, reportId: string): Promise<any>;
    remove(tenantId: string, id: string): Promise<void>;
}
