import { Controller, Get, Put, Post, Delete, Query, Body, Res, Req, Param, BadRequestException } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/types';
import { AppointmentsService, bookingSettings } from './appointments.service';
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
    private readonly appts: AppointmentsService,
  ) {}

  /** Devuelve la URL de consentimiento de Google para conectar el calendario del negocio. */
  @Get('auth-url')
  @Roles(UserRole.ADMIN)
  authUrl(@CurrentUser() u: AuthUser) {
    return { url: this.oauth.getAuthUrl(u.tenantId) };
  }

  /** Callback de Google (público): intercambia el código y redirige de vuelta a Ajustes. */
  @Public()
  @Get('callback')
  async callback(@Query('code') code: string, @Query('state') state: string, @Res() res: Response) {
    const appUrl = process.env.APP_URL || this.config.get<string>('APP_URL', 'https://factuign.ignaciojm.cloud');
    try {
      if (code && state) {
        await this.oauth.handleCallback(code, state);
        // Las plantillas de los recordatorios se piden a WhatsApp al conectar, para que estén aprobadas cuanto antes.
        this.appts.ensureReminderTemplates().catch(() => undefined);
      }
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
  @Roles(UserRole.ADMIN)
  async disconnect(@CurrentUser() u: AuthUser) {
    await this.oauth.disconnect(u.tenantId);
    return { ok: true };
  }

  /** Videollamadas de un cliente (ficha del cliente): próximas y pasadas, de la más reciente a la más antigua. */
  @Get('appointments')
  async appointments(@CurrentUser() u: AuthUser, @Query('client_id') clientId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(clientId ?? '')) return [];
    const { data, error } = await this.sb.from('appointments')
      .select('id, starts_at, ends_at, status, conversation_id, meta')
      .eq('tenant_id', u.tenantId).eq('client_id', clientId).order('starts_at', { ascending: false }).limit(50);
    if (error) return [];
    return ((data ?? []) as any[]).map(a => ({
      id: a.id, starts_at: a.starts_at, ends_at: a.ends_at, status: a.status, conversation_id: a.conversation_id,
      subject: a.meta?.subject ?? '', meet_link: a.meta?.meet_link ?? '', brief: a.meta?.brief ?? null, report_id: a.meta?.report_id ?? null,
    }));
  }

  /** Vuelve a generar el resumen del motivo de una videollamada a partir de la conversación. */
  @Post('appointments/:id/brief')
  async brief(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const brief = await this.appts.refreshBrief(u.tenantId, id);
    if (!brief) throw new BadRequestException('No se ha podido preparar el resumen: la cita no tiene conversación de WhatsApp o falta la clave de la inteligencia artificial.');
    return { brief };
  }

  /** Eventos de Google Calendar para el calendario de proyectos (?from=YYYY-MM-DD&to=YYYY-MM-DD). */
  @Get('events')
  async events(@CurrentUser() u: AuthUser, @Query('from') from: string, @Query('to') to: string) {
    const ok = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
    if (!ok(from) || !ok(to)) return { connected: false, events: [] };
    let res: { connected: boolean; events: any[]; error?: string; timezone?: string };
    try { res = await this.gcal.listEvents(u.tenantId, from, to); }
    catch (e: any) { res = { connected: true, events: [], error: e?.message ?? 'No se han podido leer los eventos de Google' }; }

    // Videollamadas reservadas en el programa: se marcan sobre su evento de Google y, si el evento
    // no ha llegado (Google desconectado o con error), se añaden igualmente para que nunca falten.
    const { data: appts } = await this.sb.from('appointments')
      .select('id, starts_at, ends_at, status, google_event_id, conversation_id, meta, client:clients(name)')
      .eq('tenant_id', u.tenantId).in('status', ['confirmed', 'pending_confirmation'])
      .gte('starts_at', `${from}T00:00:00Z`).lte('starts_at', `${to}T23:59:59Z`);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' });
    const hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false });
    const events = [...res.events];
    for (const a of (appts ?? []) as any[]) {
      const who = a.client?.name || a.meta?.name || '';
      const extra = { call: true, conversation_id: a.conversation_id ?? null, pending: a.status !== 'confirmed', who };
      const i = events.findIndex(e => a.google_event_id && e.id === a.google_event_id);
      if (i >= 0) { events[i] = { ...events[i], ...extra }; continue; }
      const start = new Date(a.starts_at);
      const end = a.ends_at ? new Date(a.ends_at) : new Date(start.getTime() + 30 * 60000);
      events.push({
        id: `appt-${a.id}`, title: a.meta?.subject ? `Cita: ${a.meta.subject}` : 'Cita', all_day: false,
        date: day.format(start), end_date: day.format(start), start_time: hm.format(start), end_time: hm.format(end), link: null, ...extra,
      });
    }
    events.sort((x, y) => `${x.date}${x.start_time}`.localeCompare(`${y.date}${y.start_time}`));
    return { ...res, events };
  }

  /* ── Disponibilidad ─────────────────────────────────────────── */
  @Get('availability')
  async getAvailability(@CurrentUser() u: AuthUser) {
    const { data } = await this.sb.from('tenants').select('agent_availability').eq('id', u.tenantId).single();
    return (data as any)?.agent_availability;
  }

  /** Plantillas de los recordatorios en WhatsApp: estado, y creación de las que falten. */
  @Get('reminder-templates') @Roles(UserRole.ADMIN)
  reminderTemplates() { return this.appts.reminderTemplatesStatus(); }

  @Post('reminder-templates') @Roles(UserRole.ADMIN)
  createReminderTemplates() { return this.appts.ensureReminderTemplates(); }

  @Put('availability')
  @Roles(UserRole.ADMIN)
  async setAvailability(@CurrentUser() u: AuthUser, @Body() body: any) {
    // Los ajustes de reserva viajan con la disponibilidad: se guardan ya normalizados.
    const b = bookingSettings(body);
    if (b.mode !== 'online' && !b.address) throw new BadRequestException('Escribe la dirección donde atiendes las citas presenciales.');
    body = { ...body, mode: b.mode, address: b.address, remind_day_before: b.dayBefore, remind_hours: b.hours };
    const { data, error } = await this.sb.from('tenants')
      .update({ agent_availability: body }).eq('id', u.tenantId)
      .select('agent_availability').single();
    if (error) throw new Error(error.message);
    return (data as any)?.agent_availability;
  }
}
