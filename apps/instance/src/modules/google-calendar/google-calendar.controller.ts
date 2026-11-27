import { Controller, Get, Put, Delete, Query, Body, Res, Req } from '@nestjs/common';
import type { Response } from 'express';
import { ConfigService } from '@nestjs/config';
import { GoogleOAuthService } from './google-oauth.service';
import { GoogleCalendarService } from './google-calendar.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import type { AuthUser } from '../auth/types';
import { Inject } from '@nestjs/common';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { SupabaseClient } from '@supabase/supabase-js';

@Controller('google-calendar')
export class GoogleCalendarController {
  constructor(
    private readonly oauth: GoogleOAuthService,
    private readonly gcal: GoogleCalendarService,
    private readonly config: ConfigService,
    @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient,
  ) {}

  /** Devuelve la URL de consentimiento de Google para conectar el calendario del negocio. */
  @Get('auth-url')
  authUrl(@CurrentUser() u: AuthUser) {
    return { url: this.oauth.getAuthUrl(u.tenantId) };
  }

  /** Callback de Google (público): intercambia el código y redirige de vuelta a Ajustes. */
  @Public()
  @Get('callback')
  async callback(@Query('code') code: string, @Query('state') state: string, @Res() res: Response) {
    const appUrl = process.env.APP_URL || this.config.get<string>('APP_URL', 'https://factuign.ignaciojm.cloud');
    try {
      if (code && state) await this.oauth.handleCallback(code, state);
      return res.redirect(`${appUrl}/settings?calendar=ok`);
    } catch {
      return res.redirect(`${appUrl}/settings?calendar=error`);
    }
  }

  @Get('status')
  status(@CurrentUser() u: AuthUser) {
    return this.oauth.getStatus(u.tenantId);
  }

  @Delete('disconnect')
  async disconnect(@CurrentUser() u: AuthUser) {
    await this.oauth.disconnect(u.tenantId);
    return { ok: true };
  }

  /** Eventos de Google Calendar para el calendario de proyectos (?from=YYYY-MM-DD&to=YYYY-MM-DD). */
  @Get('events')
  async events(@CurrentUser() u: AuthUser, @Query('from') from: string, @Query('to') to: string) {
    const ok = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
    if (!ok(from) || !ok(to)) return { connected: false, events: [] };
    try { return await this.gcal.listEvents(u.tenantId, from, to); }
    catch (e: any) { return { connected: true, events: [], error: e?.message ?? 'No se han podido leer los eventos de Google' }; }
  }

  /* ── Disponibilidad ─────────────────────────────────────────── */
  @Get('availability')
  async getAvailability(@CurrentUser() u: AuthUser) {
    const { data } = await this.sb.from('tenants').select('agent_availability').eq('id', u.tenantId).single();
    return (data as any)?.agent_availability;
  }

  @Put('availability')
  async setAvailability(@CurrentUser() u: AuthUser, @Body() body: any) {
    const { data, error } = await this.sb.from('tenants')
      .update({ agent_availability: body }).eq('id', u.tenantId)
      .select('agent_availability').single();
    if (error) throw new Error(error.message);
    return (data as any)?.agent_availability;
  }
}
