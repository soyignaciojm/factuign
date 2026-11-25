import { Injectable, CanActivate, ExecutionContext, UnauthorizedException, ForbiddenException, Inject } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { hashApiKey } from '../api-keys/api-keys.util';
import { SCOPES_KEY } from './scopes.decorator';

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const authHeader: string | undefined = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined;
    if (!token) throw new UnauthorizedException('missing API key');

    const hash = hashApiKey(token);
    const { data: key } = await this.sb.from('api_keys').select('*').eq('key_hash', hash).maybeSingle();
    if (!key || key.revoked_at || (key.expires_at && new Date(key.expires_at) < new Date())) {
      throw new UnauthorizedException('invalid or revoked API key');
    }

    const requiredScope = this.reflector.getAllAndOverride<string | undefined>(SCOPES_KEY, [context.getHandler(), context.getClass()]);
    if (requiredScope && !(key.scopes ?? []).includes(requiredScope)) {
      throw new ForbiddenException(`missing scope: ${requiredScope}`);
    }

    this.sb.from('api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', key.id)
      .then(() => {}, () => {});

    req.apiKey = { tenantId: key.tenant_id, keyId: key.id, scopes: key.scopes ?? [] };
    return true;
  }
}
