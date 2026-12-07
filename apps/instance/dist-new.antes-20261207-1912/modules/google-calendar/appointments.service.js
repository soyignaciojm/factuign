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
var AppointmentsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppointmentsService = exports.APPT_DAYBEFORE_TEMPLATE = exports.APPT_SAMEDAY_TEMPLATE = void 0;
exports.bookingSettings = bookingSettings;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const google_calendar_service_1 = require("./google-calendar.service");
const whatsapp_inbox_service_1 = require("../whatsapp/whatsapp-inbox.service");
const ycloud_provider_service_1 = require("../whatsapp/ycloud-provider.service");
const notifications_service_1 = require("../notifications/notifications.service");
exports.APPT_SAMEDAY_TEMPLATE = {
    name: 'recordatorio_cita_hoy',
    language: 'es_ES',
    category: 'UTILITY',
    bodyText: 'Hola {{1}}, te recuerdo que hoy a las {{2}} tienes tu cita. {{3}} ¿Nos confirmas que asistes?',
    example: ['Laura', '10:00', 'Dirección: Calle Mayor 12, Madrid.'],
    buttons: ['Sí, asisto', 'Cambiar cita'],
};
exports.APPT_DAYBEFORE_TEMPLATE = {
    name: 'recordatorio_cita_vispera',
    language: 'es_ES',
    category: 'UTILITY',
    bodyText: 'Hola {{1}}, te recuerdo tu cita del {{2}}. {{3}} ¿Nos confirmas que asistes?',
    example: ['Laura', 'lunes, 30 de noviembre, 10:00', 'Dirección: Calle Mayor 12, Madrid.'],
    buttons: ['Sí, asisto', 'Cambiar cita'],
};
function bookingSettings(av) {
    const mode = ['online', 'in_person', 'both'].includes(av?.mode) ? av.mode : 'online';
    const h = Number(av?.remind_hours);
    return {
        mode, address: String(av?.address ?? '').trim().slice(0, 200),
        dayBefore: av?.remind_day_before !== false,
        hours: Number.isFinite(h) && h >= 1 && h <= 12 ? Math.round(h) : 2,
    };
}
let AppointmentsService = AppointmentsService_1 = class AppointmentsService {
    sb;
    calendar;
    whatsapp;
    ycloud;
    notifications;
    logger = new common_1.Logger(AppointmentsService_1.name);
    constructor(sb, calendar, whatsapp, ycloud, notifications) {
        this.sb = sb;
        this.calendar = calendar;
        this.whatsapp = whatsapp;
        this.ycloud = ycloud;
        this.notifications = notifications;
    }
    metaColumn = null;
    async hasMeta() {
        if (this.metaColumn)
            return true;
        const { error } = await this.sb.from('appointments').select('meta').limit(1);
        this.metaColumn = !error;
        return this.metaColumn;
    }
    async patchMeta(id, current, patch) {
        if (!(await this.hasMeta()))
            return;
        await this.sb.from('appointments').update({ meta: { ...current, ...patch } }).eq('id', id);
    }
    async refreshBrief(tenantId, id) {
        if (!(await this.hasMeta()))
            return null;
        const { data: appt } = await this.sb.from('appointments').select('id, conversation_id, meta, created_at').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
        if (!appt || !appt.conversation_id)
            return null;
        const brief = await this.whatsapp.buildCallBrief(tenantId, appt.conversation_id, appt.meta?.subject ?? '', appt.created_at);
        if (!brief)
            return null;
        const d = (appt.meta?.details ?? {});
        const txt = (v) => String(v ?? '').trim().slice(0, 400);
        if (['formacion_empresa', 'centro_formacion'].includes(d.reason_type))
            brief.type = 'formacion';
        else if (d.reason_type === 'consultoria_ia')
            brief.type = 'proyecto';
        if (d.reason_type === 'centro_formacion' && !/centro|academia/i.test(brief.summary ?? ''))
            brief.summary = `${brief.summary ? `${brief.summary} ` : ''}(Colaboración con un centro de formación)`.trim();
        brief.what = brief.what || txt(d.need);
        brief.people = brief.people || txt(d.people);
        brief.deadline = brief.deadline || txt(d.deadline);
        brief.budget = brief.budget || txt(d.budget);
        brief.company = brief.company || txt(d.company);
        const wanted = brief.type === 'formacion'
            ? [['what', 'qué formación'], ['people', 'para cuántas personas'], ['budget', 'presupuesto']]
            : brief.type === 'proyecto' ? [['what', 'tipo de proyecto'], ['need', 'qué necesita'], ['deadline', 'para cuándo'], ['budget', 'presupuesto estimado']] : [];
        brief.missing = wanted.filter(([k]) => !brief[k]).map(([, label]) => label);
        const { data: fresh } = await this.sb.from('appointments').select('meta').eq('id', id).single();
        await this.patchMeta(id, fresh?.meta ?? appt.meta ?? {}, { brief });
        return brief;
    }
    firstName(full) {
        return String(full ?? '').trim().split(/\s+/)[0] ?? '';
    }
    async ensureReminderTemplates() {
        try {
            const all = await this.ycloud.listTemplates();
            const out = {};
            for (const t of [exports.APPT_SAMEDAY_TEMPLATE, exports.APPT_DAYBEFORE_TEMPLATE]) {
                const existing = all.find(x => x.name === t.name);
                if (existing) {
                    out[t.name] = existing.status;
                    continue;
                }
                const components = [
                    { type: 'BODY', text: t.bodyText, example: { body_text: [t.example] } },
                    { type: 'BUTTONS', buttons: t.buttons.map((text) => ({ type: 'QUICK_REPLY', text })) },
                ];
                const created = await this.ycloud.createTemplate({ name: t.name, category: t.category, language: t.language, components });
                out[t.name] = created?.status ?? 'PENDING';
            }
            return { ok: true, templates: out };
        }
        catch (e) {
            return { ok: false, error: JSON.stringify(e?.response?.data ?? e?.message).slice(0, 300) };
        }
    }
    async reminderTemplatesStatus() {
        try {
            const all = await this.ycloud.listTemplates();
            const out = {};
            for (const t of [exports.APPT_SAMEDAY_TEMPLATE, exports.APPT_DAYBEFORE_TEMPLATE])
                out[t.name] = all.find(x => x.name === t.name)?.status ?? 'MISSING';
            return { ok: true, templates: out };
        }
        catch (e) {
            return { ok: false, error: JSON.stringify(e?.response?.data ?? e?.message).slice(0, 300) };
        }
    }
    async settings(tenantId) {
        const { data } = await this.sb.from('tenants').select('agent_availability').eq('id', tenantId).single();
        return bookingSettings(data?.agent_availability);
    }
    async resolveMode(tenantId, asked) {
        const cfg = await this.settings(tenantId);
        if (cfg.mode !== 'both')
            return cfg.mode;
        return asked === 'in_person' ? 'in_person' : 'online';
    }
    whereLine(meta) {
        if (meta.mode === 'in_person')
            return meta.address ? `Dirección: ${meta.address}.` : 'Te esperamos.';
        return meta.meet_link ? `Enlace para conectarte: ${meta.meet_link}` : 'Te esperamos.';
    }
    async notifyOwner(tenantId, kind, appt) {
        try {
            const { data: tenant } = await this.sb.from('tenants').select('email, name').eq('id', tenantId).single();
            const to = String(process.env.LEAD_NOTIFY_EMAIL || tenant?.email || '').trim();
            if (!to)
                return;
            const meta = (appt.meta ?? {});
            let phone = '';
            if (appt.conversation_id) {
                const { data: conv } = await this.sb.from('whatsapp_conversations').select('phone').eq('id', appt.conversation_id).maybeSingle();
                phone = conv?.phone ?? '';
            }
            const base = (process.env.APP_URL ?? '').replace(/\/$/, '');
            await this.notifications.sendOwnerAppointmentEmail({
                to, kind, who: meta.name || phone || 'Un contacto', phone,
                when: await this.calendar.formatForClient(tenantId, new Date(appt.starts_at)),
                mode: meta.mode === 'in_person' ? 'in_person' : 'online', where: meta.mode === 'in_person' ? (meta.address ?? '') : (meta.meet_link ?? ''),
                subject: meta.subject ?? '', inboxUrl: appt.conversation_id ? `${base}/whatsapp?conv=${appt.conversation_id}` : `${base}/whatsapp`,
            });
        }
        catch (e) {
            this.logger.warn(`correo al dueño de la cita ${appt?.id}: ${e.message}`);
        }
    }
    async slotMinutes(tenantId) {
        const { data } = await this.sb.from('tenants').select('agent_availability').eq('id', tenantId).single();
        return data?.agent_availability?.slot_minutes ?? 30;
    }
    async bookFromAgent(params) {
        const { tenantId, conversationId } = params;
        const mode = await this.resolveMode(tenantId, params.mode);
        const minutes = await this.slotMinutes(tenantId);
        const preferred = params.date && params.time
            ? await this.calendar.resolveWallTime(tenantId, params.date, params.time)
            : null;
        if (preferred && preferred.getTime() > Date.now()) {
            const end = new Date(preferred.getTime() + minutes * 60_000);
            if (await this.calendar.isFree(tenantId, preferred, end)) {
                await this.createAndAskConfirmation({ ...params, mode, start: preferred, end });
                return { handled: true };
            }
        }
        const dateStr = params.date || new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(new Date(Date.now() + 86_400_000));
        const slots = await this.calendar.findSlots(tenantId, dateStr, 6);
        if (slots.length === 0) {
            return { handled: false, reply: 'Ahora mismo no tengo huecos disponibles ese día. ¿Te viene bien otro día?' };
        }
        const rows = await Promise.all(slots.map(async (s) => ({
            id: `appt_slot:${s.start.toISOString()}|${mode}`,
            title: (await this.calendar.formatForClient(tenantId, s.start)).slice(0, 24),
            description: params.subject?.slice(0, 60),
        })));
        await this.whatsapp.sendList(tenantId, conversationId, {
            bodyText: 'Estos son los próximos huecos disponibles. Elige el que prefieras:',
            buttonLabel: 'Ver horarios',
            sections: [{ title: 'Huecos', rows: rows.slice(0, 10) }],
        });
        return { handled: true };
    }
    async createAndAskConfirmation(params) {
        const { tenantId, conversationId } = params;
        const cfg = await this.settings(tenantId);
        const mode = cfg.mode === 'both' ? (params.mode === 'in_person' ? 'in_person' : 'online') : cfg.mode;
        let name = params.clientName ?? '';
        let email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(params.clientEmail ?? '').trim()) ? String(params.clientEmail).trim() : '';
        if (!name || !email) {
            const { data: conv } = await this.sb.from('whatsapp_conversations').select('contact_data, client:clients(name, email)').eq('id', conversationId).maybeSingle();
            name = name || conv?.client?.name || conv?.contact_data?.name || '';
            email = email || conv?.client?.email || conv?.contact_data?.email || '';
        }
        const title = params.subject ? `Cita: ${params.subject}` : `Cita con ${name || 'un contacto'}`;
        const event = await this.calendar.createMeetEvent(tenantId, {
            start: params.start, end: params.end, summary: title,
            description: `Reservada por el agente de WhatsApp (${mode === 'in_person' ? 'presencial' : 'en línea'}).${name ? ` Contacto: ${name}.` : ''}${email ? ` Correo: ${email}.` : ''}`,
            location: mode === 'in_person' ? cfg.address : undefined,
        }, mode === 'online');
        const eventId = event?.id ?? null;
        const { data: appt } = await this.sb.from('appointments').insert({
            tenant_id: tenantId, client_id: params.clientId ?? null, conversation_id: conversationId,
            google_event_id: eventId, starts_at: params.start.toISOString(), ends_at: params.end.toISOString(),
            title, status: 'pending_confirmation', created_by: 'agent',
            ...((await this.hasMeta()) ? { meta: { mode, address: mode === 'in_person' ? cfg.address : '', meet_link: mode === 'online' ? (event?.meetLink ?? null) : null, email, name, subject: params.subject ?? '', details: params.details ?? null } } : {}),
        }).select('id').single();
        if (appt?.id)
            this.refreshBrief(tenantId, appt.id).catch((e) => this.logger.warn(`resumen de la cita ${appt.id}: ${e.message}`));
        const when = await this.calendar.formatForClient(tenantId, params.start);
        await this.whatsapp.sendButtons(tenantId, conversationId, {
            bodyText: `Te propongo una cita ${mode === 'in_person' ? `presencial${cfg.address ? ` en ${cfg.address}` : ''}` : 'en línea'} para el ${when}. ¿La confirmas?`,
            buttons: [
                { id: `appt_confirm:${appt?.id}`, title: 'Confirmar' },
                { id: `appt_reschedule:${appt?.id}`, title: 'Cambiar cita' },
            ],
        });
    }
    async handleSlotChoice(tenantId, conversationId, clientId, iso) {
        const minutes = await this.slotMinutes(tenantId);
        const [isoPart, mode] = String(iso).split('|');
        const start = new Date(isoPart);
        if (isNaN(start.getTime()))
            return;
        const end = new Date(start.getTime() + minutes * 60_000);
        if (!(await this.calendar.isFree(tenantId, start, end))) {
            await this.whatsapp.sendText(tenantId, conversationId, 'Vaya, ese hueco se acaba de ocupar. ¿Probamos con otro?');
            return;
        }
        await this.createAndAskConfirmation({ tenantId, conversationId, clientId, start, end, mode });
    }
    async confirm(tenantId, conversationId, appointmentId) {
        const { data: appt } = await this.sb.from('appointments')
            .select('*').eq('id', appointmentId).eq('tenant_id', tenantId).single();
        if (!appt)
            return;
        const wasConfirmed = appt.status === 'confirmed';
        if (!['confirmed', 'pending_confirmation'].includes(appt.status) || Date.parse(appt.starts_at) < Date.now()) {
            await this.whatsapp.sendText(tenantId, conversationId, 'Esa cita ya no está vigente. Si quieres, dime qué día te viene bien y buscamos otra.');
            return;
        }
        const meta = (appt.meta ?? {});
        const when = await this.calendar.formatForClient(tenantId, new Date(appt.starts_at));
        const where = this.whereLine(meta);
        if (wasConfirmed) {
            await this.patchMeta(appointmentId, meta, { attending_at: new Date().toISOString() });
            await this.whatsapp.sendText(tenantId, conversationId, `¡Genial, nos vemos el ${when}!\n${where}`);
            return;
        }
        const patch = { confirmed_at: new Date().toISOString() };
        await this.sb.from('appointments').update({ status: 'confirmed', ...((await this.hasMeta()) ? { meta: { ...meta, ...patch } } : {}) }).eq('id', appointmentId);
        this.refreshBrief(tenantId, appt.id).catch(() => undefined);
        const mail = meta.email ? `\nTe acabo de enviar ${meta.mode === 'in_person' ? 'los datos' : 'el enlace'} también por correo.` : '';
        await this.whatsapp.sendText(tenantId, conversationId, `¡Perfecto! Tu cita del ${when} queda confirmada.\n${where}${mail}`);
        if (!meta.confirm_email_at) {
            const sent = await this.sendCallEmail(tenantId, 'confirm', { ...appt, meta: { ...meta, ...patch } }, when).catch(() => false);
            if (sent) {
                const { data: fresh } = await this.sb.from('appointments').select('meta').eq('id', appointmentId).single();
                await this.patchMeta(appointmentId, fresh?.meta ?? { ...meta, ...patch }, { confirm_email_at: new Date().toISOString() });
            }
        }
        await this.notifyOwner(tenantId, 'new', { ...appt, meta: { ...meta, ...patch } });
    }
    async startReschedule(tenantId, conversationId, clientId, appointmentId) {
        const { data: appt } = await this.sb.from('appointments')
            .select('*').eq('id', appointmentId).eq('tenant_id', tenantId).single();
        const mode = appt?.meta?.mode ?? '';
        if (appt && ['confirmed', 'pending_confirmation'].includes(appt.status)) {
            if (appt.google_event_id)
                await this.calendar.deleteEvent(tenantId, appt.google_event_id);
            await this.sb.from('appointments').update({ status: 'rescheduled' }).eq('id', appointmentId);
            if (appt.status === 'confirmed')
                await this.notifyOwner(tenantId, 'change', appt);
        }
        const dateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(new Date(Date.now() + 86_400_000));
        const slots = await this.calendar.findSlots(tenantId, dateStr, 6);
        if (slots.length === 0) {
            await this.whatsapp.sendText(tenantId, conversationId, 'Sin problema. ¿Qué día te vendría mejor?');
            return;
        }
        const rows = await Promise.all(slots.map(async (s) => ({
            id: `appt_slot:${s.start.toISOString()}|${mode}`,
            title: (await this.calendar.formatForClient(tenantId, s.start)).slice(0, 24),
        })));
        await this.whatsapp.sendList(tenantId, conversationId, {
            bodyText: 'Claro, elige un nuevo horario:',
            buttonLabel: 'Ver horarios',
            sections: [{ title: 'Huecos', rows: rows.slice(0, 10) }],
        });
    }
    async sendCallEmail(tenantId, kind, appt, when, hours) {
        const meta = { ...(appt.meta ?? {}) };
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(meta.email ?? '')) && appt.client_id) {
            const { data: client } = await this.sb.from('clients').select('email, name').eq('id', appt.client_id).maybeSingle();
            meta.email = client?.email ?? '';
            meta.name = meta.name || client?.name || '';
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(meta.email ?? '')))
            return false;
        const { data: tenant } = await this.sb.from('tenants').select('name, primary_color').eq('id', tenantId).single();
        return this.notifications.sendCallEmail({
            to: meta.email, kind, name: this.firstName(meta.name), when, meetLink: meta.meet_link ?? '',
            subject: meta.subject ?? '', companyName: tenant?.name ?? '', primaryColor: tenant?.primary_color ?? undefined,
            mode: meta.mode === 'in_person' ? 'in_person' : 'online', address: meta.address ?? '', hours,
        });
    }
    async sendReminders() {
        const now = Date.now();
        const { data: due } = await this.sb.from('appointments')
            .select('*').eq('status', 'confirmed')
            .lte('starts_at', new Date(now + 24 * 3_600_000).toISOString())
            .gte('starts_at', new Date(now).toISOString())
            .limit(100);
        if (!due?.length)
            return;
        const hasMeta = await this.hasMeta();
        const cfgs = new Map();
        for (const appt of due) {
            try {
                if (!cfgs.has(appt.tenant_id))
                    cfgs.set(appt.tenant_id, await this.settings(appt.tenant_id));
                const cfg = cfgs.get(appt.tenant_id);
                const meta = (appt.meta ?? {});
                const startsAt = Date.parse(appt.starts_at);
                const minutesLeft = (startsAt - now) / 60000;
                const confirmedAt = Date.parse(meta.confirmed_at ?? appt.created_at ?? '') || 0;
                const where = this.whereLine(meta);
                const name = this.firstName(meta.name) || 'hola';
                const buttons = [`appt_confirm:${appt.id}`, `appt_reschedule:${appt.id}`];
                if (!appt.reminder_sent_at && minutesLeft > cfg.hours * 60 + 60) {
                    const { data: claimed } = await this.sb.from('appointments')
                        .update({ reminder_sent_at: new Date().toISOString() })
                        .eq('id', appt.id).is('reminder_sent_at', null).select('id').maybeSingle();
                    const bookedInTime = confirmedAt <= startsAt - 24 * 3_600_000;
                    if (claimed && cfg.dayBefore && bookedInTime) {
                        const when = await this.calendar.formatForClient(appt.tenant_id, new Date(appt.starts_at));
                        if (appt.conversation_id)
                            await this.sendReminder(appt, exports.APPT_DAYBEFORE_TEMPLATE.name, [name, when, where], buttons, `Te recuerdo tu cita del ${when}. ${where} ¿Nos confirmas que asistes?`, { name: 'recordatorio_videollamada_vispera', buttons: true });
                        await this.sendCallEmail(appt.tenant_id, 'day_before', appt, when).catch((err) => this.logger.error(`correo víspera ${appt.id}: ${err.message}`));
                    }
                }
                if (hasMeta && minutesLeft <= cfg.hours * 60 && !meta.hour_reminder_at) {
                    const { data: fresh } = await this.sb.from('appointments').select('meta, status').eq('id', appt.id).single();
                    if (fresh?.status !== 'confirmed' || fresh?.meta?.hour_reminder_at)
                        continue;
                    await this.patchMeta(appt.id, fresh?.meta ?? meta, { hour_reminder_at: new Date().toISOString() });
                    const justConfirmed = confirmedAt > startsAt - cfg.hours * 3_600_000;
                    if (justConfirmed)
                        continue;
                    if (appt.conversation_id) {
                        const hour = new Intl.DateTimeFormat('es-ES', { timeZone: await this.calendar.timezone(appt.tenant_id), hour: '2-digit', minute: '2-digit' }).format(new Date(appt.starts_at));
                        await this.sendReminder(appt, exports.APPT_SAMEDAY_TEMPLATE.name, [name, hour, where], buttons, `Te recuerdo que hoy a las ${hour} tienes tu cita. ${where} ¿Nos confirmas que asistes?`, { name: 'recordatorio_videollamada', buttons: false });
                    }
                    const when = await this.calendar.formatForClient(appt.tenant_id, new Date(appt.starts_at));
                    await this.sendCallEmail(appt.tenant_id, 'hour_before', appt, when, cfg.hours).catch((err) => this.logger.error(`correo del mismo día ${appt.id}: ${err.message}`));
                }
            }
            catch (err) {
                this.logger.warn(`recordatorio de la cita ${appt.id}: ${err.message}`);
            }
        }
    }
    async sendReminder(appt, template, params, payloads, fallback, legacy) {
        try {
            await this.whatsapp.sendTemplateButtons(appt.tenant_id, appt.conversation_id, template, params, payloads);
            return;
        }
        catch (tplErr) {
            this.logger.warn(`plantilla ${template} no enviada (${JSON.stringify(tplErr?.response?.data ?? tplErr.message).slice(0, 160)})`);
        }
        const meta = (appt.meta ?? {});
        if (legacy && meta.mode !== 'in_person' && meta.meet_link) {
            try {
                const old = [params[0], params[1], meta.meet_link];
                if (legacy.buttons)
                    await this.whatsapp.sendTemplateButtons(appt.tenant_id, appt.conversation_id, legacy.name, old, payloads);
                else
                    await this.whatsapp.sendTemplate(appt.tenant_id, appt.conversation_id, legacy.name, old);
                return;
            }
            catch (oldErr) {
                this.logger.warn(`plantilla ${legacy.name} no enviada (${JSON.stringify(oldErr?.response?.data ?? oldErr.message).slice(0, 160)})`);
            }
        }
        await this.whatsapp.sendButtons(appt.tenant_id, appt.conversation_id, {
            bodyText: fallback,
            buttons: [{ id: payloads[0], title: 'Sí, asisto' }, { id: payloads[1], title: 'Cambiar cita' }],
        }).catch((e2) => this.logger.warn(`recordatorio por WhatsApp ${appt.id}: ${e2.message}`));
    }
};
exports.AppointmentsService = AppointmentsService;
__decorate([
    (0, schedule_1.Cron)('*/5 * * * *'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AppointmentsService.prototype, "sendReminders", null);
exports.AppointmentsService = AppointmentsService = AppointmentsService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __param(2, (0, common_1.Inject)((0, common_1.forwardRef)(() => whatsapp_inbox_service_1.WhatsappInboxService))),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient,
        google_calendar_service_1.GoogleCalendarService,
        whatsapp_inbox_service_1.WhatsappInboxService,
        ycloud_provider_service_1.YCloudProviderService,
        notifications_service_1.NotificationsService])
], AppointmentsService);
//# sourceMappingURL=appointments.service.js.map