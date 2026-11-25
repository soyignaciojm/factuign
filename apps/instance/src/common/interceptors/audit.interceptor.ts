import { Injectable, NestInterceptor, ExecutionContext, CallHandler, Inject } from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';

const AUDITED_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SKIP_PATHS      = ['/auth/', '/health', '/webhooks/'];

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(@Inject(SUPABASE_ADMIN) private sb: SupabaseClient) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const req  = context.switchToHttp().getRequest();
    const { method, url, user } = req;

    if (!AUDITED_METHODS.has(method) || SKIP_PATHS.some(p => url.includes(p)) || !user) {
      return next.handle();
    }

    return next.handle().pipe(
      tap({
        next: async () => {
          try {
            const action = method === 'POST' ? 'create'
              : method === 'DELETE' ? 'delete' : 'update';
            const segments = url.split('/').filter(Boolean);
            const table    = segments[1] ?? 'unknown'; // /v1/{table}/...
            const recordId = segments[2] ?? '*';

            await this.sb.from('audit_log').insert({
              tenant_id:  user.tenantId,
              user_id:    user.id,
              action,
              table_name: table,
              record_id:  recordId,
              ip_address: req.ip,
              user_agent: req.headers['user-agent']?.slice(0, 200),
            });
          } catch { /* No bloquear la respuesta si falla el audit */ }
        },
      }),
    );
  }
}
