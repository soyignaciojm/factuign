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
var TrainingAccessService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.TrainingAccessService = exports.TRAINING_TEMPLATES = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const systeme_mcp_service_1 = require("../systeme/systeme-mcp.service");
const notifications_service_1 = require("../notifications/notifications.service");
const whatsapp_inbox_service_1 = require("../whatsapp/whatsapp-inbox.service");
const ycloud_provider_service_1 = require("../whatsapp/ycloud-provider.service");
const training_history_1 = require("./training-history");
exports.TRAINING_TEMPLATES = {
    invoice: {
        name: 'formacion_factura', language: 'es_ES', category: 'UTILITY',
        bodyText: 'Hola {{1}}, ya tienes reservada tu plaza en {{2}}. Aquí puedes ver tu factura y hacer el pago: {{3}} Cualquier duda, escríbeme por aquí.',
        example: ['Laura', 'Claude para directivos', 'https://factuign.ignaciojm.cloud/portal/c/abc/invoice/def'],
    },
    access: {
        name: 'formacion_acceso', language: 'es_ES', category: 'UTILITY',
        bodyText: 'Hola {{1}}, hemos recibido tu pago de {{2}}. Ya tienes acceso al curso, entra desde aquí: {{3}} Entras con el mismo correo con el que te apuntaste.',
        example: ['Laura', 'Claude para directivos', 'https://www.klevor.io/school/course/claude'],
    },
    paid: {
        name: 'formacion_pago', language: 'es_ES', category: 'UTILITY',
        bodyText: 'Hola {{1}}, hemos recibido tu pago de {{2}}. Tu plaza queda confirmada, nos vemos en la formación.',
        example: ['Laura', 'Claude para directivos'],
    },
    reminder: {
        name: 'formacion_recordatorio', language: 'es_ES', category: 'UTILITY',
        bodyText: 'Hola {{1}}, te recuerdo que {{2}} empieza {{3}}. {{4}} Si tienes cualquier duda, escríbeme por aquí.',
        example: ['Laura', 'Claude para directivos', 'mañana, jueves 10 de diciembre, a las 16:00', 'Lugar: Academia MACU, Málaga.'],
    },
};
const firstName = (full) => String(full ?? '').trim().split(/\s+/)[0] ?? '';
let TrainingAccessService = TrainingAccessService_1 = class TrainingAccessService {
    sb;
    systeme;
    notifications;
    whatsapp;
    ycloud;
    logger = new common_1.Logger(TrainingAccessService_1.name);
    running = false;
    templatesChecked = 0;
    constructor(sb, systeme, notifications, whatsapp, ycloud) {
        this.sb = sb;
        this.systeme = systeme;
        this.notifications = notifications;
        this.whatsapp = whatsapp;
        this.ycloud = ycloud;
    }
    async cron() {
        if (this.running)
            return;
        this.running = true;
        try {
            await this.grantPending();
        }
        catch (e) {
            this.logger.error(`grantPending: ${e.message}`);
        }
        finally {
            this.running = false;
        }
    }
    async ensureTemplates() {
        const out = {};
        const all = await this.ycloud.listTemplates();
        for (const t of Object.values(exports.TRAINING_TEMPLATES)) {
            const existing = all.find(x => x.name === t.name);
            if (existing) {
                out[t.name] = existing.status;
                continue;
            }
            const created = await this.ycloud.createTemplate({
                name: t.name, category: t.category, language: t.language,
                components: [{ type: 'BODY', text: t.bodyText, example: { body_text: [t.example] } }],
            });
            out[t.name] = created?.status ?? 'PENDING';
        }
        return out;
    }
    async wa(tenantId, clientId, text, tpl, params) {
        if (Date.now() - this.templatesChecked > 6 * 3600000) {
            this.templatesChecked = Date.now();
            await this.ensureTemplates().catch((e) => this.logger.warn(`plantillas de formación: ${JSON.stringify(e?.response?.data ?? e.message).slice(0, 200)}`));
        }
        return this.whatsapp.notifyClient(tenantId, clientId, text, { name: tpl.name, params })
            .catch((e) => { this.logger.warn(`WhatsApp al cliente ${clientId}: ${e.message}`); return 'none'; });
    }
    async grantPending(onlyProjectId) {
        let q = this.sb.from('projects').select('id, tenant_id, name, status, start_date, sections, training, currency').eq('kind', 'training').in('status', ['draft', 'active']);
        if (onlyProjectId)
            q = q.eq('id', onlyProjectId);
        const { data: projects, error } = await q;
        if (error || !projects?.length)
            return [];
        const list = projects;
        const { data: invoices } = await this.sb.from('invoices')
            .select('id, client_id, project_id, status, total, currency, payment_link, sent_at, paid_at')
            .in('project_id', list.map(p => p.id)).eq('type', 'invoice');
        const done = [];
        const tz = 'Europe/Madrid';
        const now = new Date();
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now);
        const hm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
        const nowLocal = Date.parse(`${today}T${hm}:00Z`);
        const recent = (iso) => !!iso && Date.now() - Date.parse(iso) < 24 * 3600000;
        const appUrl = (process.env.APP_URL ?? '').replace(/\/$/, '');
        for (const p of list) {
            const t = p.training ?? {};
            const inv = (invoices ?? []).filter(i => i.project_id === p.id && !['cancelled', 'draft'].includes(i.status));
            const ids = [...new Set([...(0, training_history_1.studentIds)(t), ...inv.map(i => i.client_id)])].filter(Boolean);
            if (!ids.length)
                continue;
            const start = (0, training_history_1.trainingStart)(p);
            const hasTime = !!start.date && start.time !== '00:00';
            const startLocal = start.date ? Date.parse(`${start.date}T${hasTime ? start.time : '00:00'}:00Z`) : null;
            const dayBeforeFrom = startLocal === null ? null : hasTime ? startLocal - 24 * 3600000 : startLocal - 14 * 3600000;
            const dayBeforeUntil = startLocal === null ? null : hasTime ? startLocal - 3 * 3600000 : startLocal;
            const students = (Array.isArray(t.students) ? t.students : []).map((s) => ({ ...s }));
            const patch = new Map();
            const mark = (cid, fields) => patch.set(cid, { ...(patch.get(cid) ?? {}), ...fields });
            const get = (cid) => ({ ...(students.find(s => s?.client_id === cid) ?? {}), ...(patch.get(cid) ?? {}) });
            const { data: clients } = await this.sb.from('clients').select('id, name, email, phone_whatsapp').in('id', ids);
            const course = Number(t.systeme_course?.id) > 0 ? t.systeme_course : null;
            let tenant = null;
            const getTenant = async () => tenant ?? (tenant = (await this.sb.from('tenants').select('name, primary_color').eq('id', p.tenant_id).single()).data ?? {});
            for (const cid of ids) {
                const client = (clients ?? []).find(c => c.id === cid);
                if (!client)
                    continue;
                const name = firstName(client.name);
                const invoice = inv.find(i => i.client_id === cid);
                const log = (what, ok, err) => done.push({ client: client.name ?? cid, training: p.name, what, ok, error: err });
                if (invoice && !get(cid).invoice_wa_at) {
                    let sent = 'omitido';
                    if (get(cid).by !== 'agent' && invoice.status !== 'paid' && recent(invoice.sent_at)) {
                        const link = invoice.payment_link || `${appUrl}/portal/c/${cid}/invoice/${invoice.id}`;
                        sent = await this.wa(p.tenant_id, cid, `Hola${name ? ` ${name}` : ''}, ya tienes reservada tu plaza en «${p.name}». Aquí puedes ver tu factura y hacer el pago:\n${link}\nTambién te la he enviado por correo.`, exports.TRAINING_TEMPLATES.invoice, [name || 'hola', p.name, link]);
                        log(`factura por WhatsApp (${sent})`, sent !== 'none');
                    }
                    mark(cid, { invoice_wa_at: new Date().toISOString(), invoice_wa: sent });
                }
                if (invoice?.status === 'paid') {
                    const st = get(cid);
                    if (course && !st.access_at && !(st.access_error_at && Date.now() - Date.parse(st.access_error_at) < 30 * 60000)) {
                        const r = await this.systeme.grantCourseAccess({ name: client.name, email: client.email, phone: client.phone_whatsapp }, Number(course.id));
                        if (r.ok) {
                            let courseUrl = course.url ?? '';
                            if (!courseUrl)
                                courseUrl = (await this.systeme.listCourses().catch(() => [])).find(c => c.id === Number(course.id))?.url ?? '';
                            const tn = await getTenant();
                            await this.notifications.sendCourseAccessEmail({
                                to: client.email, name: client.name ?? '', training: p.name, course: course.name ?? p.name, courseUrl,
                                companyName: tn.name ?? '', primaryColor: tn.primary_color ?? undefined,
                            }).catch((e) => this.logger.error(`sendCourseAccessEmail: ${e.message}`));
                            const via = await this.wa(p.tenant_id, cid, `Hola${name ? ` ${name}` : ''}, hemos recibido tu pago de «${p.name}». Ya tienes acceso al curso${courseUrl ? `, entra desde aquí:\n${courseUrl}\n` : '. '}Entras con el mismo correo con el que te apuntaste; te he enviado los detalles también por correo.`, exports.TRAINING_TEMPLATES.access, [name || 'hola', p.name, courseUrl || 'el enlace que te he enviado por correo']);
                            mark(cid, { access_at: new Date().toISOString(), access_wa: via, access_error: null, access_error_at: null });
                            this.logger.log(`Acceso al curso ${course.id} para el cliente ${cid} (${p.name})`);
                        }
                        else {
                            mark(cid, { access_error: String(r.error ?? 'error').slice(0, 200), access_error_at: new Date().toISOString() });
                        }
                        log('acceso al curso', r.ok, r.error);
                    }
                    else if (!course && !st.paid_wa_at) {
                        let via = 'omitido';
                        if (recent(invoice.paid_at)) {
                            via = await this.wa(p.tenant_id, cid, `Hola${name ? ` ${name}` : ''}, hemos recibido tu pago de «${p.name}». Tu plaza queda confirmada, nos vemos en la formación.`, exports.TRAINING_TEMPLATES.paid, [name || 'hola', p.name]);
                            log(`pago confirmado por WhatsApp (${via})`, via !== 'none');
                        }
                        mark(cid, { paid_wa_at: new Date().toISOString(), paid_wa: via });
                    }
                }
                if (startLocal !== null && nowLocal < startLocal) {
                    const st = get(cid);
                    const kind = hasTime && !st.remind_2h_at && nowLocal >= startLocal - 2 * 3600000 ? '2h'
                        : !st.remind_day_at && !st.remind_2h_at && dayBeforeFrom !== null && nowLocal >= dayBeforeFrom && nowLocal < dayBeforeUntil ? 'day'
                            : null;
                    if (kind) {
                        const [y, m, d] = start.date.split('-').map(Number);
                        const dayText = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('es-ES', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
                        const isToday = start.date === today;
                        const when = kind === '2h' ? `${isToday ? 'hoy' : 'esta madrugada'} a las ${start.time}` : `${isToday ? 'hoy' : 'mañana'}, ${dayText}${hasTime ? `, a las ${start.time}` : ''}`;
                        const online = t.modality === 'online';
                        const link = course?.url || (/^https?:\/\//.test(String(t.location ?? '')) ? String(t.location) : '');
                        const place = /^https?:\/\//.test(String(t.location ?? '')) ? '' : String(t.location ?? '');
                        const detail = online
                            ? (link ? `Enlace para entrar: ${link}` : place ? `Será en ${place}; te envío el enlace por aquí.` : 'Te envío el enlace para entrar por aquí.')
                            : `${place ? `Lugar: ${place}.` : ''}${hasTime ? ` Hora: ${start.time}.` : ''}${t.modality === 'mixta' && link ? ` Si te conectas online: ${link}` : ''}`.trim() || 'Te confirmo el lugar por aquí.';
                        const tn = await getTenant();
                        if (client.email)
                            await this.notifications.sendTrainingReminderEmail({
                                to: client.email, name: client.name ?? '', training: p.name, when, kind, online,
                                place, time: hasTime ? start.time : '', link, companyName: tn.name ?? '', primaryColor: tn.primary_color ?? undefined,
                            }).catch((e) => this.logger.error(`sendTrainingReminderEmail: ${e.message}`));
                        const via = await this.wa(p.tenant_id, cid, `Hola${name ? ` ${name}` : ''}, te recuerdo que «${p.name}» empieza ${when}.\n${detail}`, exports.TRAINING_TEMPLATES.reminder, [name || 'hola', p.name, when, detail.replace(/\s*\n\s*/g, ' ')]);
                        mark(cid, kind === '2h' ? { remind_2h_at: new Date().toISOString(), remind_2h_wa: via } : { remind_day_at: new Date().toISOString(), remind_day_wa: via });
                        log(`recordatorio ${kind === '2h' ? '2 h antes' : 'del día antes'} (correo: ${client.email ? 'sí' : 'no'}, WhatsApp: ${via})`, true);
                    }
                }
            }
            if (patch.size) {
                const { data: fresh } = await this.sb.from('projects').select('training').eq('id', p.id).single();
                const merged = Array.isArray(fresh?.training?.students) ? [...fresh.training.students] : [];
                for (const [cid, fields] of patch) {
                    const i = merged.findIndex(m => m?.client_id === cid);
                    if (i >= 0)
                        merged[i] = { ...merged[i], ...fields };
                    else
                        merged.push({ client_id: cid, added_at: new Date().toISOString(), ...fields });
                }
                await this.sb.from('projects').update({ training: { ...(fresh?.training ?? t), students: merged } }).eq('id', p.id);
            }
        }
        return done;
    }
};
exports.TrainingAccessService = TrainingAccessService;
__decorate([
    (0, schedule_1.Cron)('*/2 * * * *'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], TrainingAccessService.prototype, "cron", null);
exports.TrainingAccessService = TrainingAccessService = TrainingAccessService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient,
        systeme_mcp_service_1.SystemeMcpService,
        notifications_service_1.NotificationsService,
        whatsapp_inbox_service_1.WhatsappInboxService,
        ycloud_provider_service_1.YCloudProviderService])
], TrainingAccessService);
//# sourceMappingURL=training-access.service.js.map