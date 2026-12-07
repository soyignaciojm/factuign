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
Object.defineProperty(exports, "__esModule", { value: true });
exports.GoogleCalendarController = void 0;
const common_1 = require("@nestjs/common");
const roles_decorator_1 = require("../auth/decorators/roles.decorator");
const types_1 = require("../auth/types");
const appointments_service_1 = require("./appointments.service");
const config_1 = require("@nestjs/config");
const google_oauth_service_1 = require("./google-oauth.service");
const google_calendar_service_1 = require("./google-calendar.service");
const current_user_decorator_1 = require("../auth/decorators/current-user.decorator");
const public_decorator_1 = require("../auth/decorators/public.decorator");
const common_2 = require("@nestjs/common");
const supabase_provider_1 = require("../../config/supabase.provider");
const supabase_js_1 = require("@supabase/supabase-js");
let GoogleCalendarController = class GoogleCalendarController {
    oauth;
    gcal;
    config;
    sb;
    appts;
    constructor(oauth, gcal, config, sb, appts) {
        this.oauth = oauth;
        this.gcal = gcal;
        this.config = config;
        this.sb = sb;
        this.appts = appts;
    }
    authUrl(u) {
        return { url: this.oauth.getAuthUrl(u.tenantId) };
    }
    async callback(code, state, res) {
        const appUrl = process.env.APP_URL || this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');
        try {
            if (code && state) {
                await this.oauth.handleCallback(code, state);
                this.appts.ensureReminderTemplates().catch(() => undefined);
            }
            return res.redirect(`${appUrl}/settings?calendar=ok`);
        }
        catch {
            return res.redirect(`${appUrl}/settings?calendar=error`);
        }
    }
    status(u) {
        return this.oauth.getStatus(u.tenantId);
    }
    async disconnect(u) {
        await this.oauth.disconnect(u.tenantId);
        return { ok: true };
    }
    async appointments(u, clientId) {
        if (!/^[0-9a-f-]{36}$/i.test(clientId ?? ''))
            return [];
        const { data, error } = await this.sb.from('appointments')
            .select('id, starts_at, ends_at, status, conversation_id, meta')
            .eq('tenant_id', u.tenantId).eq('client_id', clientId).order('starts_at', { ascending: false }).limit(50);
        if (error)
            return [];
        return (data ?? []).map(a => ({
            id: a.id, starts_at: a.starts_at, ends_at: a.ends_at, status: a.status, conversation_id: a.conversation_id,
            subject: a.meta?.subject ?? '', meet_link: a.meta?.meet_link ?? '', brief: a.meta?.brief ?? null, report_id: a.meta?.report_id ?? null,
        }));
    }
    async brief(u, id) {
        const brief = await this.appts.refreshBrief(u.tenantId, id);
        if (!brief)
            throw new common_1.BadRequestException('No se ha podido preparar el resumen: la cita no tiene conversación de WhatsApp o falta la clave de OpenAI.');
        return { brief };
    }
    async events(u, from, to) {
        const ok = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
        if (!ok(from) || !ok(to))
            return { connected: false, events: [] };
        let res;
        try {
            res = await this.gcal.listEvents(u.tenantId, from, to);
        }
        catch (e) {
            res = { connected: true, events: [], error: e?.message ?? 'No se han podido leer los eventos de Google' };
        }
        const { data: appts } = await this.sb.from('appointments')
            .select('id, starts_at, ends_at, status, google_event_id, conversation_id, meta, client:clients(name)')
            .eq('tenant_id', u.tenantId).in('status', ['confirmed', 'pending_confirmation'])
            .gte('starts_at', `${from}T00:00:00Z`).lte('starts_at', `${to}T23:59:59Z`);
        const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' });
        const hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false });
        const events = [...res.events];
        for (const a of (appts ?? [])) {
            const who = a.client?.name || a.meta?.name || '';
            const extra = { call: true, conversation_id: a.conversation_id ?? null, pending: a.status !== 'confirmed', who };
            const i = events.findIndex(e => a.google_event_id && e.id === a.google_event_id);
            if (i >= 0) {
                events[i] = { ...events[i], ...extra };
                continue;
            }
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
    async getAvailability(u) {
        const { data } = await this.sb.from('tenants').select('agent_availability').eq('id', u.tenantId).single();
        return data?.agent_availability;
    }
    reminderTemplates() { return this.appts.reminderTemplatesStatus(); }
    createReminderTemplates() { return this.appts.ensureReminderTemplates(); }
    async setAvailability(u, body) {
        const b = (0, appointments_service_1.bookingSettings)(body);
        if (b.mode !== 'online' && !b.address)
            throw new common_1.BadRequestException('Escribe la dirección donde atiendes las citas presenciales.');
        body = { ...body, mode: b.mode, address: b.address, remind_day_before: b.dayBefore, remind_hours: b.hours };
        const { data, error } = await this.sb.from('tenants')
            .update({ agent_availability: body }).eq('id', u.tenantId)
            .select('agent_availability').single();
        if (error)
            throw new Error(error.message);
        return data?.agent_availability;
    }
};
exports.GoogleCalendarController = GoogleCalendarController;
__decorate([
    (0, common_1.Get)('auth-url'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], GoogleCalendarController.prototype, "authUrl", null);
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Get)('callback'),
    __param(0, (0, common_1.Query)('code')),
    __param(1, (0, common_1.Query)('state')),
    __param(2, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", Promise)
], GoogleCalendarController.prototype, "callback", null);
__decorate([
    (0, common_1.Get)('status'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], GoogleCalendarController.prototype, "status", null);
__decorate([
    (0, common_1.Delete)('disconnect'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], GoogleCalendarController.prototype, "disconnect", null);
__decorate([
    (0, common_1.Get)('appointments'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)('client_id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], GoogleCalendarController.prototype, "appointments", null);
__decorate([
    (0, common_1.Post)('appointments/:id/brief'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], GoogleCalendarController.prototype, "brief", null);
__decorate([
    (0, common_1.Get)('events'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)('from')),
    __param(2, (0, common_1.Query)('to')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String]),
    __metadata("design:returntype", Promise)
], GoogleCalendarController.prototype, "events", null);
__decorate([
    (0, common_1.Get)('availability'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], GoogleCalendarController.prototype, "getAvailability", null);
__decorate([
    (0, common_1.Get)('reminder-templates'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], GoogleCalendarController.prototype, "reminderTemplates", null);
__decorate([
    (0, common_1.Post)('reminder-templates'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], GoogleCalendarController.prototype, "createReminderTemplates", null);
__decorate([
    (0, common_1.Put)('availability'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], GoogleCalendarController.prototype, "setAvailability", null);
exports.GoogleCalendarController = GoogleCalendarController = __decorate([
    (0, common_1.Controller)('google-calendar'),
    __param(3, (0, common_2.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [google_oauth_service_1.GoogleOAuthService,
        google_calendar_service_1.GoogleCalendarService,
        config_1.ConfigService,
        supabase_js_1.SupabaseClient,
        appointments_service_1.AppointmentsService])
], GoogleCalendarController);
//# sourceMappingURL=google-calendar.controller.js.map