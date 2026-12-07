import { AdminConfigService } from './admin-config.service';
import { StripeConfigDto, YCloudConfigDto, SystemeConfigDto, SmtpConfigDto } from './dto/config.dto';
export declare class AdminConfigController {
    private svc;
    constructor(svc: AdminConfigService);
    status(): Promise<{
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
    saveStripe(dto: StripeConfigDto): Promise<{
        ok: boolean;
        message: string;
    }>;
    saveYCloud(dto: YCloudConfigDto): Promise<{
        ok: boolean;
        message: string;
    }>;
    saveSysteme(dto: SystemeConfigDto): Promise<{
        ok: boolean;
        message: string;
    }>;
    saveSmtp(dto: SmtpConfigDto): Promise<{
        ok: boolean;
        message: string;
    }>;
    testStripe(body: {
        secret_key?: string;
    }): Promise<{
        ok: boolean;
        error?: string;
    }>;
    testYCloud(body: {
        api_key?: string;
    }): Promise<{
        ok: boolean;
        templates?: number;
        error?: string;
    }>;
    testSmtp(body: {
        host?: string;
        port?: string;
        user?: string;
        pass?: string;
    }): Promise<{
        ok: boolean;
        error?: string;
    }>;
    saveOpenAI(body: {
        api_key?: string;
    }): Promise<{
        ok: boolean;
        message: string;
    }>;
    testOpenAI(body: {
        api_key?: string;
    }): Promise<{
        ok: boolean;
        model?: string;
        error?: string;
    }>;
    getAIPrompt(): {
        role: string;
        instructions: string;
    };
    saveAIPrompt(body: {
        role?: string;
        instructions?: string;
    }): Promise<{
        ok: boolean;
    }>;
    getNumbering(): {
        credit_note_prefix: string;
    };
    saveNumbering(body: {
        credit_note_prefix?: string;
    }): Promise<{
        ok: boolean;
    }>;
    getPdfTemplate(): {
        template: string | null;
    };
    savePdfTemplate(body: {
        template: string;
    }): {
        ok: boolean;
    };
    getReportExample(): {
        content: string | null;
    };
    saveReportExample(body: {
        content: string;
    }): {
        ok: boolean;
    };
}
