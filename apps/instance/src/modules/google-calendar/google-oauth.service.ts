import { Injectable, Inject, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { google } from 'googleapis';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';

/**
 * Gestiona el OAuth de Google Calendar por negocio. Las credenciales de la app de Google
 * (client id/secret) se configuran desde Ajustes → Agenda (AdminConfigService → .env/process.env);
 * el refresh_token del negocio se guarda en la fila de `tenants`.
 */
@Injectable()
export class GoogleOAuthService {
  private readonly logger = new Logger(GoogleOAuthService.name);
  private static readonly SCOPES = [
    'https://www.googleapis.com/auth/calendar.events',
    'https://www.googleapis.com/auth/calendar.readonly',
    'https://www.googleapis.com/auth/userinfo.email',
  ];

  constructor(
    private readonly config: ConfigService,
    @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient,
  ) {}

  private env(key: string, fallback = ''): string {
    return process.env[key] || this.config.get<string>(key) || fallback;
  }

  private get redirectUri(): string {
    return this.env('GOOGLE_OAUTH_REDIRECT_URI')
      || `${this.env('APP_URL', 'https://factuign.ignaciojm.cloud')}/v1/google-calendar/callback`;
  }

  /** Cliente OAuth2 base (sin tokens de negocio). */
  private baseClient(): any {
    const clientId = this.env('GOOGLE_OAUTH_CLIENT_ID');
    const clientSecret = this.env('GOOGLE_OAUTH_CLIENT_SECRET');
    if (!clientId || !clientSecret) {
      throw new BadRequestException('Google Calendar no configurado. Añade el Client ID y Secret en Ajustes → Agenda.');
    }
    return new google.auth.OAuth2(clientId, clientSecret, this.redirectUri);
  }

  /** URL de consentimiento para que el negocio autorice su calendario. `state` = tenantId. */
  getAuthUrl(tenantId: string): string {
    return this.baseClient().generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: GoogleOAuthService.SCOPES,
      state: tenantId,
    });
  }

  /** Intercambia el código por tokens y persiste el refresh_token + email en el tenant. */
  async handleCallback(code: string, tenantId: string): Promise<void> {
    const client = this.baseClient();
    const { tokens } = await client.getToken(code);
    if (!tokens.refresh_token) {
      // Google solo devuelve refresh_token en el primer consentimiento; prompt:'consent' fuerza que siempre venga.
      throw new BadRequestException('Google no devolvió refresh_token. Revoca el acceso en tu cuenta de Google y reconecta.');
    }
    client.setCredentials(tokens);
    let email: string | undefined;
    try {
      const oauth2 = google.oauth2({ version: 'v2', auth: client });
      const me = await oauth2.userinfo.get();
      email = me.data.email ?? undefined;
    } catch { /* email es opcional */ }

    await this.sb.from('tenants').update({
      google_calendar_refresh_token: tokens.refresh_token,
      google_calendar_email: email ?? null,
    }).eq('id', tenantId);
    this.logger.log(`Google Calendar conectado para tenant ${tenantId} (${email ?? 'sin email'})`);
  }

  /** Cliente OAuth2 autenticado con el refresh_token del negocio (auto-refresca el access token). */
  async getClient(tenantId: string): Promise<any | null> {
    const { data } = await this.sb.from('tenants')
      .select('google_calendar_refresh_token').eq('id', tenantId).single();
    const refreshToken = (data as any)?.google_calendar_refresh_token;
    if (!refreshToken) return null;
    const client = this.baseClient();
    client.setCredentials({ refresh_token: refreshToken });
    return client;
  }

  async disconnect(tenantId: string): Promise<void> {
    await this.sb.from('tenants').update({
      google_calendar_refresh_token: null,
      google_calendar_email: null,
    }).eq('id', tenantId);
  }

  async getStatus(tenantId: string) {
    const { data } = await this.sb.from('tenants')
      .select('google_calendar_email, google_calendar_refresh_token').eq('id', tenantId).single();
    const configured = !!this.env('GOOGLE_OAUTH_CLIENT_ID') && !!this.env('GOOGLE_OAUTH_CLIENT_SECRET');
    return {
      credentials_configured: configured,
      connected: !!(data as any)?.google_calendar_refresh_token,
      email: (data as any)?.google_calendar_email ?? null,
      redirect_uri: this.redirectUri,
    };
  }
}
