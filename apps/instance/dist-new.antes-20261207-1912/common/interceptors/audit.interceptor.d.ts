import { NestInterceptor, ExecutionContext, CallHandler } from '@nestjs/common';
import { Observable } from 'rxjs';
import { SupabaseClient } from '@supabase/supabase-js';
export declare class AuditInterceptor implements NestInterceptor {
    private sb;
    constructor(sb: SupabaseClient);
    intercept(context: ExecutionContext, next: CallHandler): Observable<any>;
}
