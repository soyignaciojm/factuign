import { OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
export type LicenseStatus = 'valid' | 'grace' | 'expired' | 'unconfigured';
interface LicensePayload {
    instance_id: string;
    tenant_name: string;
    plan: string;
    valid_until: string;
    issued_at: string;
}
export declare class LicenseService implements OnModuleInit {
    private config;
    private readonly logger;
    private status;
    private payload;
    private lastCheck;
    private checkInterval;
    constructor(config: ConfigService);
    onModuleInit(): Promise<void>;
    checkLicense(): Promise<LicenseStatus>;
    getStatus(): LicenseStatus;
    getPayload(): LicensePayload | null;
    isBlocked(): boolean;
    private verifyJwt;
}
export {};
