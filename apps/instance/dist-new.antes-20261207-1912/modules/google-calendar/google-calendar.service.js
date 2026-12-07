"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var GoogleCalendarService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.GoogleCalendarService = void 0;
const common_1 = require("@nestjs/common");
const supabase_js_1 = require("@supabase/supabase-js");
const googleapis_1 = require("googleapis");
const supabase_provider_1 = require("../../config/supabase.provider");
const google_oauth_service_1 = require("./google-oauth.service");
const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
function tzOffsetMs(instant, timeZone) {
    const dtf = new Intl.DateTimeFormat('en-US', {
        timeZone, hour12: false,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    const map = {};
    for (const p of dtf.formatToParts(instant))
        map[p.type] = p.value;
    const asUTC = Date.UTC(+map.year, +map.month - 1, +map.day, +map.hour, +map.minute, +map.second);
    return asUTC - instant.getTime();
}
function wallToUtc(y, mo, d, h, mi, timeZone) {
    const utcGuess = Date.UTC(y, mo - 1, d, h, mi);
    const off = tzOffsetMs(new Date(utcGuess), timeZone);
    return new Date(utcGuess - off);
}
let GoogleCalendarService = GoogleCalendarService_1 = class GoogleCalendarService {
    sb;
    oauth;
    logger = new common_1.Logger(GoogleCalendarService_1.name);
    constructor(sb, oauth) {
        this.sb = sb;
        this.oauth = oauth;
    }
    async loadTenant(tenantId) {
        const { data } = await this.sb.from('tenants')
            .select('agent_availability, google_calendar_id').eq('id', tenantId).single();
        if (!data)
            return null;
        return {
            availability: data.agent_availability,
            calendarId: data.google_calendar_id ?? 'primary',
        };
    }
    async calendar(tenantId) {
        const client = await this.oauth.getClient(tenantId);
        if (!client)
            return null;
        return googleapis_1.google.calendar({ version: 'v3', auth: client });
    }
    async listEvents(tenantId, fromIso, toIso) {
        const cal = await this.calendar(tenantId);
        const t = await this.loadTenant(tenantId);
        if (!cal || !t)
            return { connected: false, events: [] };
        const tz = await this.timezone(tenantId);
        const res = await cal.events.list({
            calendarId: t.calendarId, singleEvents: true, orderBy: 'startTime', maxResults: 500,
            timeMin: new Date(`${fromIso}T00:00:00Z`).toISOString(), timeMax: new Date(`${toIso}T23:59:59Z`).toISOString(),
        });
        const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz });
        const hm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false });
        const events = (res.data.items ?? []).filter(e => e.status !== 'cancelled').map(e => {
            const allDay = !!e.start?.date;
            const start = allDay ? null : new Date(e.start.dateTime);
            const end = allDay ? null : new Date(e.end.dateTime);
            const lastDay = allDay ? new Date(Date.parse(`${e.end.date}T00:00:00Z`) - 86400000).toISOString().slice(0, 10) : day.format(end);
            return {
                id: e.id, title: e.summary || '(sin título)', all_day: allDay,
                date: allDay ? e.start.date : day.format(start), end_date: lastDay,
                start_time: allDay ? '' : hm.format(start), end_time: allDay ? '' : hm.format(end),
                link: e.htmlLink ?? null,
            };
        });
        return { connected: true, timezone: tz, events };
    }
    async getFreeBusy(tenantId, from, to) {
        const cal = await this.calendar(tenantId);
        const t = await this.loadTenant(tenantId);
        if (!cal || !t)
            return [];
        const res = await cal.freebusy.query({
            requestBody: { timeMin: from.toISOString(), timeMax: to.toISOString(), items: [{ id: t.calendarId }] },
        });
        const busy = res.data.calendars?.[t.calendarId]?.busy ?? [];
        return busy.map(b => ({ start: new Date(b.start), end: new Date(b.end) }));
    }
    async findSlots(tenantId, dateStr, max = 6) {
        const t = await this.loadTenant(tenantId);
        if (!t)
            return [];
        const av = t.availability;
        const [y, mo, d] = dateStr.split('-').map(Number);
        if (!y || !mo || !d)
            return [];
        const midday = wallToUtc(y, mo, d, 12, 0, av.timezone);
        const weekdayIdx = new Date(midday.toLocaleString('en-US', { timeZone: av.timezone })).getDay();
        const range = av.hours?.[WEEKDAY_KEYS[weekdayIdx]];
        if (!range)
            return [];
        const [sh, sm] = range[0].split(':').map(Number);
        const [eh, em] = range[1].split(':').map(Number);
        const dayStart = wallToUtc(y, mo, d, sh, sm, av.timezone);
        const dayEnd = wallToUtc(y, mo, d, eh, em, av.timezone);
        const step = (av.slot_minutes ?? 30) * 60_000;
        const busy = await this.getFreeBusy(tenantId, dayStart, dayEnd);
        const now = Date.now();
        const slots = [];
        for (let ts = dayStart.getTime(); ts + step <= dayEnd.getTime() + 1; ts += step) {
            const start = new Date(ts);
            const end = new Date(ts + step);
            if (start.getTime() <= now)
                continue;
            const overlaps = busy.some(b => start < b.end && end > b.start);
            if (!overlaps)
                slots.push({ start, end });
            if (slots.length >= max)
                break;
        }
        return slots;
    }
    async isFree(tenantId, start, end) {
        const busy = await this.getFreeBusy(tenantId, start, end);
        return !busy.some(b => start < b.end && end > b.start);
    }
    async createEvent(tenantId, ev) {
        return (await this.createMeetEvent(tenantId, ev, false))?.id ?? null;
    }
    async createMeetEvent(tenantId, ev, withMeet = true) {
        const cal = await this.calendar(tenantId);
        const t = await this.loadTenant(tenantId);
        if (!cal || !t)
            return null;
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
    async createAllDayEvent(tenantId, ev) {
        const cal = await this.calendar(tenantId);
        const t = await this.loadTenant(tenantId);
        if (!cal || !t)
            return null;
        const next = new Date(Date.parse(`${ev.date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
        const res = await cal.events.insert({
            calendarId: t.calendarId,
            requestBody: {
                summary: ev.summary, description: ev.description,
                start: { date: ev.date }, end: { date: next }, transparency: 'transparent',
                reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 900 }, { method: 'email', minutes: 900 }] },
            },
        });
        return res.data.id ?? null;
    }
    async updateEvent(tenantId, eventId, ev) {
        const cal = await this.calendar(tenantId);
        const t = await this.loadTenant(tenantId);
        if (!cal || !t)
            return;
        await cal.events.patch({
            calendarId: t.calendarId, eventId,
            requestBody: {
                start: { dateTime: ev.start.toISOString(), timeZone: t.availability.timezone },
                end: { dateTime: ev.end.toISOString(), timeZone: t.availability.timezone },
            },
        });
    }
    async deleteEvent(tenantId, eventId) {
        const cal = await this.calendar(tenantId);
        const t = await this.loadTenant(tenantId);
        if (!cal || !t)
            return;
        try {
            await cal.events.delete({ calendarId: t.calendarId, eventId });
        }
        catch (err) {
            this.logger.warn(`deleteEvent ${eventId}: ${err.message}`);
        }
    }
    async resolveWallTime(tenantId, dateStr, timeStr) {
        const t = await this.loadTenant(tenantId);
        const tz = t?.availability.timezone ?? 'Europe/Madrid';
        const [y, mo, d] = dateStr.split('-').map(Number);
        const [h, mi] = timeStr.split(':').map(Number);
        if (!y || !mo || !d || h == null || mi == null)
            return null;
        return wallToUtc(y, mo, d, h, mi, tz);
    }
    async timezone(tenantId) {
        const t = await this.loadTenant(tenantId);
        return t?.availability.timezone ?? 'Europe/Madrid';
    }
    async formatForClient(tenantId, date) {
        const t = await this.loadTenant(tenantId);
        const tz = t?.availability.timezone ?? 'Europe/Madrid';
        return new Intl.DateTimeFormat('es-ES', {
            timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
        }).format(date);
    }
};
exports.GoogleCalendarService = GoogleCalendarService;
exports.GoogleCalendarService = GoogleCalendarService = GoogleCalendarService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient,
        google_oauth_service_1.GoogleOAuthService])
], GoogleCalendarService);
//# sourceMappingURL=google-calendar.service.js.map