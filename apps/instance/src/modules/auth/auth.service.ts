import { Injectable, UnauthorizedException, Inject, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { LoginDto } from './dto/login.dto';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { NotificationsService } from '../notifications/notifications.service';
import { AuthUser } from './types';
import { LicenseService } from '../license/license.service';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private config: ConfigService,
    @Inject(SUPABASE_ADMIN) private supabaseAdmin: SupabaseClient,
    private notifications: NotificationsService,
  ) {}

  async login(dto: LoginDto) {
    const supabase = createClient(
      this.config.get('SUPABASE_URL')!,
      this.config.get('SUPABASE_ANON_KEY')!,
    );
    const { data, error } = await supabase.auth.signInWithPassword({
      email: dto.email,
      password: dto.password,
    });
    if (error) throw new UnauthorizedException('Correo o contraseña incorrectos');
    const { data: row } = await this.supabaseAdmin
      .from('users').select('role').eq('id', data.user!.id).maybeSingle();
    return {
      access_token: data.session!.access_token,
      refresh_token: data.session!.refresh_token,
      expires_in: data.session!.expires_in,
      user: {
        id: data.user!.id,
        email: data.user!.email,
        role: row?.role ?? 'viewer',
      },
    };
  }

  async refresh(refreshToken: string) {
    const supabase = createClient(
      this.config.get('SUPABASE_URL')!,
      this.config.get('SUPABASE_ANON_KEY')!,
    );
    const { data, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
    if (error) throw new UnauthorizedException('Invalid refresh token');
    return {
      access_token: data.session!.access_token,
      refresh_token: data.session!.refresh_token,
    };
  }

  /**
   * Genera el enlace de recuperación vía la API admin de Supabase (bypasea el envío de email
   * propio de Supabase, muy limitado sin SMTP personalizado) y lo envía con el SMTP de factuIGN
   * ya configurado. Siempre responde éxito, exista o no la cuenta, para no filtrar qué emails
   * están registrados.
   */
  async forgotPassword(email: string): Promise<{ ok: true }> {
    try {
      // Sin correo propio configurado, el enlace lo envía el servidor de licencias (solo al titular).
      if (!(process.env.SMTP_HOST || this.config.get<string>('SMTP_HOST'))) {
        await LicenseService.instance()?.requestRecovery(String(email ?? '').trim().toLowerCase());
        return { ok: true };
      }
      const appUrl = process.env.APP_URL || this.config.get<string>('APP_URL', 'http://localhost:4000');
      const { data, error } = await this.supabaseAdmin.auth.admin.generateLink({
        type: 'recovery',
        email,
        options: { redirectTo: `${appUrl}/reset-password` },
      });
      if (error || !data?.properties?.action_link) {
        this.logger.warn(`forgotPassword: no se pudo generar enlace para ${email}: ${error?.message}`);
        return { ok: true };
      }
      await this.notifications.sendPasswordResetEmail(email, data.properties.action_link);
    } catch (err: any) {
      this.logger.error(`forgotPassword error: ${err.message}`);
    }
    return { ok: true };
  }

  /** El rol y el negocio salen de la tabla `users` (los resuelve el guard), no del token. */
  getMe(user: AuthUser) {
    return { id: user.id, email: user.email, role: user.role, tenantId: user.tenantId };
  }
}
