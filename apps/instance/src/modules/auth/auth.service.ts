import { Injectable, UnauthorizedException, Inject, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { LoginDto } from './dto/login.dto';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { NotificationsService } from '../notifications/notifications.service';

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
    if (error) throw new UnauthorizedException(error.message);
    return {
      access_token: data.session!.access_token,
      refresh_token: data.session!.refresh_token,
      expires_in: data.session!.expires_in,
      user: {
        id: data.user!.id,
        email: data.user!.email,
        role: data.user!.user_metadata?.role ?? 'user',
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
      const appUrl = process.env.APP_URL || this.config.get<string>('APP_URL', 'https://factuign.ignaciojm.cloud');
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

  async getMe(token: string) {
    const supabase = createClient(
      this.config.get('SUPABASE_URL')!,
      this.config.get('SUPABASE_ANON_KEY')!,
    );
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user) throw new UnauthorizedException();
    return { id: user.id, email: user.email, role: user.user_metadata?.role ?? 'user' };
  }
}
