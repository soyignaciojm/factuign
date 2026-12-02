import {
  Injectable, CanActivate, ExecutionContext, UnauthorizedException, ForbiddenException, Inject,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { ConfigService } from '@nestjs/config';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AuthUser, UserRole } from '../types';
import { SUPABASE_ADMIN } from '../../../config/supabase.provider';

interface Identity { role: UserRole; tenantId: string; at: number }

const IDENTITY_TTL_MS = 60_000;
const ROLES = new Set<string>(Object.values(UserRole));

/**
 * Resuelve quién es el usuario (rol y negocio) desde la tabla `users`, que solo
 * escribe el servidor. Nunca desde `user_metadata`: ese dato lo puede cambiar el
 * propio usuario desde el navegador con `supabase.auth.updateUser`.
 */
@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  private readonly cache = new Map<string, Identity>();

  constructor(
    private reflector: Reflector,
    private config: ConfigService,
    @Inject(SUPABASE_ADMIN) private admin: SupabaseClient,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const token = this.extractToken(request);
    if (!token) throw new UnauthorizedException('Missing token');

    const supabase = createClient(
      this.config.get('SUPABASE_URL')!,
      this.config.get('SUPABASE_ANON_KEY')!,
    );

    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user) throw new UnauthorizedException('Invalid token');

    const identity = await this.identityOf(user.id);
    request.user = {
      id: user.id,
      email: user.email!,
      role: identity.role,
      tenantId: identity.tenantId,
    } as AuthUser;
    request.token = token;
    return true;
  }

  /** Rol y negocio del usuario según la tabla `users`. Sin fila activa no hay acceso. */
  async identityOf(userId: string): Promise<Identity> {
    const hit = this.cache.get(userId);
    if (hit && Date.now() - hit.at < IDENTITY_TTL_MS) return hit;

    const { data, error } = await this.admin
      .from('users')
      .select('tenant_id, role, is_active')
      .eq('id', userId)
      .maybeSingle();

    if (error) throw new ForbiddenException('No se ha podido comprobar el usuario');
    if (!data || data.is_active === false || !data.tenant_id) {
      this.cache.delete(userId);
      throw new ForbiddenException('Usuario sin acceso a esta instalación');
    }

    const identity: Identity = {
      role: ROLES.has(data.role) ? (data.role as UserRole) : UserRole.VIEWER,
      tenantId: data.tenant_id,
      at: Date.now(),
    };
    this.cache.set(userId, identity);
    if (this.cache.size > 500) this.cache.delete(this.cache.keys().next().value!);
    return identity;
  }

  private extractToken(request: any): string | null {
    const auth = request.headers.authorization;
    return auth?.startsWith('Bearer ') ? auth.slice(7) : null;
  }
}
