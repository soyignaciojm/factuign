import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { LoginDto } from './dto/login.dto';
export declare class AuthService {
    private config;
    private supabaseAdmin;
    constructor(config: ConfigService, supabaseAdmin: SupabaseClient);
    login(dto: LoginDto): Promise<{
        access_token: string;
        refresh_token: string;
        expires_in: number;
        user: {
            id: string;
            email: string | undefined;
            role: any;
        };
    }>;
    refresh(refreshToken: string): Promise<{
        access_token: string;
        refresh_token: string;
    }>;
    getMe(token: string): Promise<{
        id: string;
        email: string | undefined;
        role: any;
    }>;
}
