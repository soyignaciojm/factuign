import { Injectable, Inject, Logger } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { google } from 'googleapis';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { GoogleOAuthService } from './google-oauth.service';

export interface Slot { start: Date; end: Date; }

interface Availability {
  timezone: string;
  slot_minutes: number;
  hours: Record<string, [string, string] | undefined>; // mon..sun -> ["09:00","18:00"]
}

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** Offset (wall-time − UTC) en ms para un instante y zona dados, vía Intl (sin librerías de TZ). */
function tzOffsetMs(instant: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const map: Record<string, string> = {};
  for (const p of dtf.formatToParts(instant)) map[p.type] = p.value;
  const asUTC = Date.UTC(+map.year, +map.month - 1, +map.day, +map.hour, +map.minute, +map.second);
  return asUTC - instant.getTime();
}

/** Convierte una hora de pared (en `timeZone`) al instante UTC correcto. */
function wallToUtc(y: number, mo: number, d: number, h: number, mi: number, timeZone: string): Date {
  const utcGuess = Date.UTC(y, mo - 1, d, h, mi);
  const off = tzOffsetMs(new Date(utcGuess), timeZone);
  return new Date(utcGuess - off);
}

@Injectable()
export class GoogleCalendarService {
  private readonly logger = new Logger(GoogleCalendarService.name);

  constructor(
    @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient,
    private readonly oauth: GoogleOAuthService,
  ) {}

  private async loadTenant(tenantId: string): Promise<{ availability: Availability; calendarId: string } | null> {
    const { data } = await this.sb.from('tenants')
      .select('agent_availability, google_calendar_id').eq('id', tenantId).single();
    if (!data) return null;
    return {
      availability: (data as any).agent_availability,
      calendarId: (data as any).google_calendar_id ?? 'primary',
    };
  }

  private async calendar(tenantId: string) {
    const client = await this.oauth.getClient(tenantId);
    if (!client) return null;
    return google.calendar({ version: 'v3', auth: client });
  }

  /**
   * Eventos del Google Calendar del negocio entre dos fechas, ya convertidos a día y hora de su zona horaria,
   * para pintarlos en el calendario de proyectos. `connected: false` si no hay cuenta conectada.
   */
  async listEvents(tenantId: string, fromIso: string, toIso: string) {
    const cal = await this.calendar(tenantId);
    const t = await this.loadTenant(tenantId);
    if (!cal || !t) return { connected: false, events: [] as any[] };
    const tz = await this.timezone(tenantId);
    const res = await cal.events.list({
      calendarId: t.calendarId, singleEvents: true, orderBy: 'startTime', maxResults: 500,
      timeMin: new Date(`${fromIso}T00:00:00Z`).toISOString(), timeMax: new Date(`${toIso}T23:59:59Z`).toISOString(),
    });
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz });
    const hm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false });
    const events = (res.data.items ?? []).filter(e => e.status !== 'cancelled').map(e => {
      const allDay = !!e.start?.date;
      const start = allDay ? null : new Date(e.start!.dateTime!);
      const end = allDay ? null : new Date(e.end!.dateTime!);
      // En eventos de día completo Google da la fecha de fin como el día siguiente (exclusiva).
      const lastDay = allDay ? new Date(Date.parse(`${e.end!.date}T00:00:00Z`) - 86400000).toISOString().slice(0, 10) : day.format(end!);
      return {
        id: e.id, title: e.summary || '(sin título)', all_day: allDay,
        date: allDay ? e.start!.date! : day.format(start!), end_date: lastDay,
        start_time: allDay ? '' : hm.format(start!), end_time: allDay ? '' : hm.format(end!),
        link: e.htmlLink ?? null,
      };
    });
    return { connected: true, timezone: tz, events };
  }

  /** Intervalos ocupados del calendario del negocio entre dos instantes. */
  async getFreeBusy(tenantId: string, from: Date, to: Date): Promise<Slot[]> {
    const cal = await this.calendar(tenantId);
    const t = await this.loadTenant(tenantId);
    if (!cal || !t) return [];
    const res = await cal.freebusy.query({
      requestBody: { timeMin: from.toISOString(), timeMax: to.toISOString(), items: [{ id: t.calendarId }] },
    });
    const busy = res.data.calendars?.[t.calendarId]?.busy ?? [];
    return busy.map(b => ({ start: new Date(b.start!), end: new Date(b.end!) }));
  }

  /** Huecos disponibles para una fecha (YYYY-MM-DD) según disponibilidad − ocupación de Google. */
  async findSlots(tenantId: string, dateStr: string, max = 6): Promise<Slot[]> {
    const t = await this.loadTenant(tenantId);
    if (!t) return [];
    const av = t.availability;
    const [y, mo, d] = dateStr.split('-').map(Number);
    if (!y || !mo || !d) return [];

    // Día de la semana en la zona del negocio
    const midday = wallToUtc(y, mo, d, 12, 0, av.timezone);
    const weekdayIdx = new Date(midday.toLocaleString('en-US', { timeZone: av.timezone })).getDay();
    const range = av.hours?.[WEEKDAY_KEYS[weekdayIdx]];
    if (!range) return []; // día no laborable

    const [sh, sm] = range[0].split(':').map(Number);
    const [eh, em] = range[1].split(':').map(Number);
    const dayStart = wallToUtc(y, mo, d, sh, sm, av.timezone);
    const dayEnd = wallToUtc(y, mo, d, eh, em, av.timezone);
    const step = (av.slot_minutes ?? 30) * 60_000;

    const busy = await this.getFreeBusy(tenantId, dayStart, dayEnd);
    const now = Date.now();
    const slots: Slot[] = [];
    for (let ts = dayStart.getTime(); ts + step <= dayEnd.getTime() + 1; ts += step) {
      const start = new Date(ts);
      const end = new Date(ts + step);
      if (start.getTime() <= now) continue; // no ofrecer huecos pasados
      const overlaps = busy.some(b => start < b.end && end > b.start);
      if (!overlaps) slots.push({ start, end });
      if (slots.length >= max) break;
    }
    return slots;
  }

  /**
   * ¿Es este inicio uno de los huecos que el negocio ofrece? Dentro de su horario, en el futuro y libre.
   * Se usa cuando la hora llega de fuera (el botón de una lista): no basta con que la agenda esté libre.
   */
  async isOfferedSlot(tenantId: string, start: Date): Promise<boolean> {
    if (isNaN(start.getTime()) || start.getTime() <= Date.now()) return false;
    const t = await this.loadTenant(tenantId);
    if (!t) return false;
    const dateStr = new Intl.DateTimeFormat('en-CA', { timeZone: t.availability?.timezone || 'Europe/Madrid' }).format(start);
    const slots = await this.findSlots(tenantId, dateStr, 500);
    return slots.some(s => s.start.getTime() === start.getTime());
  }

  /** ¿Está libre exactamente este intervalo? */
  async isFree(tenantId: string, start: Date, end: Date): Promise<boolean> {
    const busy = await this.getFreeBusy(tenantId, start, end);
    return !busy.some(b => start < b.end && end > b.start);
  }

  async createEvent(tenantId: string, ev: { start: Date; end: Date; summary: string; description?: string }): Promise<string | null> {
    return (await this.createMeetEvent(tenantId, ev, false))?.id ?? null;
  }

  /** Crea el evento y, si se pide, le añade una videollamada de Google Meet. Devuelve su id y el enlace. */
  async createMeetEvent(tenantId: string, ev: { start: Date; end: Date; summary: string; description?: string; location?: string }, withMeet = true): Promise<{ id: string | null; meetLink: string | null } | null> {
    const cal = await this.calendar(tenantId);
    const t = await this.loadTenant(tenantId);
    if (!cal || !t) return null;
    const res = await cal.events.insert({
      calendarId: t.calendarId,
      conferenceDataVersion: withMeet ? 1 : 0,
      requestBody: {
        summary: ev.summary, description: ev.description, ...(ev.location ? { location: ev.location } : {}),
        start: { dateTime: ev.start.toISOString(), timeZone: t.availability.timezone },
        end: { dateTime: ev.end.toISOString(), timeZone: t.availability.timezone },
        ...(withMeet ? { conferenceData: { createRequest: { requestId: `factuign-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, conferenceSolutionKey: { type: 'hangoutsMeet' } } } } : {}),
      },
    });
    const meetLink = res.data.hangoutLink
      ?? res.data.conferenceData?.entryPoints?.find(e => e.entryPointType === 'video')?.uri ?? null;
    return { id: res.data.id ?? null, meetLink };
  }

  /** Evento de día completo (fechas y plazos de un informe de reunión), con aviso la víspera a las 9:00. */
  async createAllDayEvent(tenantId: string, ev: { date: string; summary: string; description?: string }): Promise<string | null> {
    const cal = await this.calendar(tenantId);
    const t = await this.loadTenant(tenantId);
    if (!cal || !t) return null;
    const next = new Date(Date.parse(`${ev.date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
    const res = await cal.events.insert({
      calendarId: t.calendarId,
      requestBody: {
        summary: ev.summary, description: ev.description,
        start: { date: ev.date }, end: { date: next }, transparency: 'transparent',
        // En un evento de día completo los minutos cuentan desde las 00:00: 900 min antes = las 9:00 del día anterior.
        reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 900 }, { method: 'email', minutes: 900 }] },
      },
    });
    return res.data.id ?? null;
  }

  async updateEvent(tenantId: string, eventId: string, ev: { start: Date; end: Date }): Promise<void> {
    const cal = await this.calendar(tenantId);
    const t = await this.loadTenant(tenantId);
    if (!cal || !t) return;
    await cal.events.patch({
      calendarId: t.calendarId, eventId,
      requestBody: {
        start: { dateTime: ev.start.toISOString(), timeZone: t.availability.timezone },
        end: { dateTime: ev.end.toISOString(), timeZone: t.availability.timezone },
      },
    });
  }

  async deleteEvent(tenantId: string, eventId: string): Promise<void> {
    const cal = await this.calendar(tenantId);
    const t = await this.loadTenant(tenantId);
    if (!cal || !t) return;
    try {
      await cal.events.delete({ calendarId: t.calendarId, eventId });
    } catch (err: any) {
      this.logger.warn(`deleteEvent ${eventId}: ${err.message}`);
    }
  }

  /** Convierte una fecha (YYYY-MM-DD) + hora (HH:MM) en la zona del negocio a un instante UTC. */
  async resolveWallTime(tenantId: string, dateStr: string, timeStr: string): Promise<Date | null> {
    const t = await this.loadTenant(tenantId);
    const tz = t?.availability.timezone ?? 'Europe/Madrid';
    const [y, mo, d] = dateStr.split('-').map(Number);
    const [h, mi] = timeStr.split(':').map(Number);
    if (!y || !mo || !d || h == null || mi == null) return null;
    return wallToUtc(y, mo, d, h, mi, tz);
  }

  async timezone(tenantId: string): Promise<string> {
    const t = await this.loadTenant(tenantId);
    return t?.availability.timezone ?? 'Europe/Madrid';
  }

  /** Formatea un instante en la zona del negocio para mostrarlo al cliente en WhatsApp. */
  async formatForClient(tenantId: string, date: Date): Promise<string> {
    const t = await this.loadTenant(tenantId);
    const tz = t?.availability.timezone ?? 'Europe/Madrid';
    return new Intl.DateTimeFormat('es-ES', {
      timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
    }).format(date);
  }
}
