import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
export declare class AdminConfigService {
    private config;
    private client;
    private readonly logger;
    private readonly envPath;
    private readonly pdfTemplatePath;
    constructor(config: ConfigService, client: SupabaseClient);
    getIntegrationsStatus(): Promise<{
        stripe: {
            configured: boolean;
            key_preview: string | null;
            publishable_key: string;
            webhook_configured: boolean;
            webhook_key_preview: string | null;
        };
        ycloud: {
            configured: boolean;
            key_preview: string | null;
            phone_number: string;
        };
        systeme_io: {
            configured: boolean;
            webhook_url: string;
        };
        smtp: {
            configured: boolean;
            host: string;
            port: string;
            user: string;
            from: string;
        };
        openai: {
            configured: boolean;
            key_preview: string | null;
        };
        redis: {
            host: string;
            port: string;
        };
    }>;
    updateEnvVars(vars: Record<string, string>): Promise<void>;
    saveStripeConfig(dto: any): Promise<{
        ok: boolean;
        message: string;
    }>;
    saveYCloudConfig(dto: any): Promise<{
        ok: boolean;
        message: string;
    }>;
    saveSystemeConfig(dto: any): Promise<{
        ok: boolean;
        message: string;
    }>;
    saveSmtpConfig(dto: any): Promise<{
        ok: boolean;
        message: string;
    }>;
    testStripe(secretKey?: string): Promise<{
        ok: boolean;
        error?: string;
    }>;
    testYCloud(apiKey?: string): Promise<{
        ok: boolean;
        templates?: number;
        error?: string;
    }>;
    testSmtp(dto?: {
        host?: string;
        port?: string | number;
        user?: string;
        pass?: string;
    }): Promise<{
        ok: boolean;
        error?: string;
    }>;
    saveOpenAIConfig(dto: {
        api_key?: string;
    }): Promise<{
        ok: boolean;
        message: string;
    }>;
    getAIPromptConfig(): {
        role: string;
        instructions: string;
    };
    saveAIPromptConfig(dto: {
        role?: string;
        instructions?: string;
    }): Promise<{
        ok: boolean;
    }>;
    testOpenAI(apiKey?: string): Promise<{
        ok: boolean;
        model?: string;
        error?: string;
    }>;
    getPdfTemplate(): string | null;
    savePdfTemplate(html: string): void;
    private get reportExamplePath();
    getReportExample(): string | null;
    saveReportExample(content: string): void;
    private preview;
}
