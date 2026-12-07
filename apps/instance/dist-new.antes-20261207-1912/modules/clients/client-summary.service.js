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
var ClientSummaryService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.ClientSummaryService = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const notifications_service_1 = require("../notifications/notifications.service");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const training_history_1 = require("../projects/training-history");
const STATUSES = ['active', 'frozen', 'not_interested'];
const money = (n, cur = 'EUR') => new Intl.NumberFormat('es-ES', { style: 'currency', currency: cur || 'EUR' }).format(n || 0);
const niceDate = (iso) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('es-ES', { timeZone: 'UTC', day: 'numeric', month: 'long' }); };
let ClientSummaryService = class ClientSummaryService {
    static { ClientSummaryService_1 = this; }
    sb;
    notifications;
    logger = new common_1.Logger(ClientSummaryService_1.name);
    constructor(sb, notifications) {
        this.sb = sb;
        this.notifications = notifications;
    }
    static NO_CONTACT_DAYS = 7;
    async noContact(tenantId) {
        const out = new Map();
        const since = new Date(Date.now() - 120 * 86400000).toISOString();
        const { data: convs } = await this.sb.from('whatsapp_conversations').select('id, client_id, phone').eq('tenant_id', tenantId).not('client_id', 'is', null);
        const convIds = (convs ?? []).map(c => c.id);
        const msgsRes = convIds.length
            ? await this.sb.from('whatsapp_messages').select('conversation_id, direction, created_at').in('conversation_id', convIds).gte('created_at', since).order('created_at', { ascending: true }).limit(5000)
            : { data: [], error: null };
        const emailsRes = await this.sb.from('client_emails').select('client_id, direction, sent_at').eq('tenant_id', tenantId).gte('sent_at', since).order('sent_at', { ascending: true }).limit(5000);
        const byClient = new Map();
        const push = (cid, e) => byClient.set(cid, [...(byClient.get(cid) ?? []), e]);
        const convOf = new Map((convs ?? []).map(c => [c.id, c]));
        for (const m of (msgsRes.data ?? [])) {
            const c = convOf.get(m.conversation_id);
            if (!c)
                continue;
            push(c.client_id, { at: Date.parse(m.created_at), inbound: m.direction === 'inbound', channel: String(c.phone).startsWith('web:') ? 'Chat web' : 'WhatsApp' });
        }
        for (const e of (emailsRes.error ? [] : (emailsRes.data ?? [])))
            push(e.client_id, { at: Date.parse(e.sent_at), inbound: e.direction === 'in', channel: 'Correo' });
        for (const [cid, list] of byClient) {
            list.sort((a, b) => a.at - b.at);
            const lastIn = [...list].reverse().find(e => e.inbound)?.at ?? 0;
            const attempts = list.filter(e => !e.inbound && e.at > lastIn + (lastIn ? 12 * 3600000 : 0));
            if (!attempts.length)
                continue;
            const lastTry = attempts[attempts.length - 1].at;
            const days = Math.floor((Date.now() - lastTry) / 86400000);
            if (days < ClientSummaryService_1.NO_CONTACT_DAYS)
                continue;
            out.set(cid, {
                since: new Date(attempts[0].at).toISOString(), last_attempt: new Date(lastTry).toISOString(), days,
                attempts: attempts.length, channels: [...new Set(attempts.map(a => a.channel))],
                last_reply: lastIn ? new Date(lastIn).toISOString() : null,
            });
        }
        return out;
    }
    async noContactClients(tenantId) {
        const map = await this.noContact(tenantId);
        if (!map.size)
            return [];
        const { data } = await this.sb.from('clients').select('id, name, company, email, phone_whatsapp, custom_data').eq('tenant_id', tenantId).in('id', [...map.keys()]);
        return (data ?? [])
            .filter(c => !['frozen', 'not_interested'].includes(c.custom_data?.status))
            .map(c => ({ id: c.id, name: c.name, company: c.company ?? '', email: c.email ?? '', phone: c.phone_whatsapp ?? '', ...map.get(c.id) }))
            .sort((a, b) => b.days - a.days);
    }
    async weeklyNoContact(force = false) {
        try {
            const { data: tenant } = await this.sb.from('tenants').select('id, email, primary_color').limit(1).maybeSingle();
            if (!tenant)
                return { sent: false, clients: 0 };
            const clients = await this.noContactClients(tenant.id);
            if (!clients.length && !force)
                return { sent: false, clients: 0 };
            const to = process.env.LEAD_NOTIFY_EMAIL || tenant.email;
            if (!to)
                return { sent: false, clients: clients.length };
            await this.notifications.sendNoContactEmail({ to, primaryColor: tenant.primary_color ?? undefined, appUrl: (process.env.APP_URL ?? '').replace(/\/$/, ''), clients });
            this.logger.log(`Correo semanal de «no contacto»: ${clients.length} clientes`);
            return { sent: true, clients: clients.length };
        }
        catch (e) {
            this.logger.error(`weeklyNoContact: ${e.message}`);
            return { sent: false, clients: 0 };
        }
    }
    async setStatus(tenantId, id, body) {
        if (!STATUSES.includes(body?.status))
            throw new common_1.BadRequestException('Estado no válido');
        const { data: client } = await this.sb.from('clients').select('custom_data').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
        if (!client)
            throw new common_1.NotFoundException('Cliente no encontrado');
        const custom = { ...(client.custom_data ?? {}) };
        custom.status = body.status;
        custom.status_note = String(body.note ?? '').trim().slice(0, 300);
        custom.status_at = new Date().toISOString();
        const { error } = await this.sb.from('clients').update({ custom_data: custom }).eq('id', id).eq('tenant_id', tenantId);
        if (error)
            throw new common_1.BadRequestException(error.message);
        return { status: custom.status, note: custom.status_note, at: custom.status_at };
    }
    async summary(tenantId, id) {
        const { data: client } = await this.sb.from('clients').select('*').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
        if (!client)
            throw new common_1.NotFoundException('Cliente no encontrado');
        const c = client;
        const tz = 'Europe/Madrid';
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
        const daysTo = (iso) => Math.round((Date.parse(iso.slice(0, 10)) - Date.parse(today)) / 86400000);
        const isIso = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v);
        const sev = (d) => (d === null ? 'info' : d < 0 ? 'late' : d <= 7 ? 'soon' : 'info');
        const safe = async (q) => { const r = await q; return r.error ? [] : (r.data ?? []); };
        const [invoices, projectsAll, reports, tasks, appts, convs, emails] = await Promise.all([
            safe(this.sb.from('invoices').select('id, type, status, invoice_number, total, currency, due_date, project_id, created_at, paid_at, sent_at').eq('tenant_id', tenantId).eq('client_id', id).order('created_at', { ascending: false })),
            safe(this.sb.from('projects').select('*').eq('tenant_id', tenantId)),
            safe(this.sb.from('design_reports').select('id, full_analysis, created_at').eq('tenant_id', tenantId).eq('client_id', id).order('created_at', { ascending: false }).limit(30)),
            safe(this.sb.from('tasks').select('id, title, due_date, done_at').eq('tenant_id', tenantId).eq('client_id', id).is('done_at', null)),
            safe(this.sb.from('appointments').select('id, starts_at, status, meta').eq('tenant_id', tenantId).eq('client_id', id).in('status', ['confirmed', 'pending_confirmation']).gte('starts_at', new Date().toISOString()).order('starts_at', { ascending: true })),
            safe(this.sb.from('whatsapp_conversations').select('id, phone, last_message_at, last_message, contact_data').eq('tenant_id', tenantId).eq('client_id', id).order('last_message_at', { ascending: false })),
            safe(this.sb.from('client_emails').select('direction, subject, sent_at').eq('tenant_id', tenantId).eq('client_id', id).order('sent_at', { ascending: false }).limit(200)),
        ]);
        const pending = [];
        const add = (kind, text, date, link, severity) => {
            const days = date ? daysTo(date) : null;
            pending.push({ kind, text, date: date ? date.slice(0, 10) : null, days, severity: severity ?? sev(days), link });
        };
        const live = invoices.filter(i => i.type === 'invoice' && i.status !== 'cancelled');
        const paid = live.filter(i => i.status === 'paid');
        const unpaid = live.filter(i => !['paid', 'draft', 'refunded'].includes(i.status) && Number(i.total) > 0);
        const cur = live[0]?.currency ?? 'EUR';
        const sum = (l) => l.reduce((a, i) => a + (Number(i.total) || 0), 0);
        for (const i of unpaid)
            add('invoice', `Factura ${i.invoice_number} de ${money(Number(i.total), i.currency)} sin cobrar`, isIso(i.due_date) ? i.due_date : null, '/invoices', isIso(i.due_date) && daysTo(i.due_date) < 0 ? 'late' : 'soon');
        for (const i of live.filter(i => i.status === 'draft'))
            add('invoice', `Factura ${i.invoice_number} en borrador, sin enviar`, null, '/invoices', 'info');
        for (const q of invoices.filter(i => i.type === 'quote' && ['sent', 'viewed'].includes(i.status)))
            add('quote', `Presupuesto ${q.invoice_number} de ${money(Number(q.total), q.currency)} pendiente de respuesta`, null, '/quotes', 'soon');
        for (const q of invoices.filter(i => i.type === 'quote' && i.status === 'draft'))
            add('quote', `Presupuesto ${q.invoice_number} en borrador, sin enviar`, null, '/quotes', 'info');
        const now = new Date();
        const hm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
        const enrollments = [];
        for (const p of projectsAll.filter(p => p.kind === 'training' && p.status !== 'cancelled')) {
            const t = p.training ?? {};
            const inv = live.find(i => i.project_id === p.id);
            const student = (Array.isArray(t.students) ? t.students : []).find((s) => s?.client_id === id);
            if (!inv && !student && !(0, training_history_1.studentIds)(t).includes(id))
                continue;
            const { date, time } = (0, training_history_1.trainingStart)(p);
            const started = p.status === 'completed' || (!!date && (date < today || (date === today && time <= hm)));
            const price = Number(t.price) || 0;
            const course = Number(t.systeme_course?.id) > 0;
            const steps = [{ label: 'Inscrito', done: true, detail: student?.added_at ? `desde el ${niceDate(student.added_at)}` : '' }];
            if (price > 0) {
                steps.push({ label: 'Factura emitida', done: !!inv && inv.status !== 'draft', detail: inv ? `${inv.invoice_number} · ${money(Number(inv.total), inv.currency)}` : 'sin factura' });
                steps.push({ label: 'Pagada', done: inv?.status === 'paid', detail: inv?.status === 'paid' && inv.paid_at ? `el ${niceDate(inv.paid_at)}` : '' });
            }
            if (course)
                steps.push({ label: 'Acceso al curso', done: !!student?.access_at, detail: student?.access_at ? `enviado el ${niceDate(student.access_at)}` : (student?.access_error ? 'ha fallado, se reintenta' : '') });
            const first = steps.find(s => !s.done);
            const missing = !first ? '' : first.label === 'Factura emitida' ? (inv ? 'enviarle la factura' : 'emitirle la factura')
                : first.label === 'Pagada' ? `que pague la factura ${inv?.invoice_number ?? ''} (${money(Number(inv?.total), inv?.currency)})`.replace('  ', ' ')
                    : 'darle el acceso al curso';
            enrollments.push({ id: p.id, name: p.name, start: date, state: started ? 'done' : 'upcoming', modality: t.modality ?? 'presencial', steps, closed: !first, missing });
            if (first && !started)
                add('enrollment', `Matrícula de «${p.name}»: falta ${missing}`, date, `/projects/${p.id}`, date && daysTo(date) <= 7 ? 'soon' : 'info');
            else if (first && started && first.label === 'Pagada')
                add('enrollment', `«${p.name}» ya empezó y la factura sigue sin pagar`, date, `/projects/${p.id}`, 'late');
        }
        enrollments.sort((a, b) => (b.start ?? '').localeCompare(a.start ?? ''));
        const projects = projectsAll.filter(p => p.kind !== 'training' && p.client_id === id);
        const openProjects = projects.filter(p => ['draft', 'active'].includes(p.status));
        for (const p of openProjects) {
            const sections = Array.isArray(p.sections) ? p.sections : [];
            const todo = sections.filter(s => !['completed', 'done', 'cancelled'].includes(s.status));
            const dated = todo.filter(s => isIso(s.due_date)).sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
            for (const s of dated.filter(s => daysTo(s.due_date) < 0))
                add('project', `«${p.name}»: la fase «${s.name}» va con retraso`, s.due_date, `/projects/${p.id}`, 'late');
            const next = dated.find(s => daysTo(s.due_date) >= 0);
            if (next)
                add('project', `«${p.name}»: siguiente fase «${String(next.name).trim()}»${next.start_time ? ` (${String(next.start_time).slice(0, 5)}${next.end_time ? `–${String(next.end_time).slice(0, 5)}` : ''})` : ''}`, next.due_date, `/projects/${p.id}`);
            else if (todo.length && !dated.length)
                add('project', `«${p.name}»: ${todo.length} ${todo.length === 1 ? 'fase pendiente' : 'fases pendientes'} sin fecha`, null, `/projects/${p.id}`, 'info');
            if (isIso(p.end_date))
                add('project', `Entrega de «${p.name}»`, p.end_date, `/projects/${p.id}`);
            if (p.status === 'draft')
                add('project', `«${p.name}» sigue en borrador (sin activar)`, null, `/projects/${p.id}`, 'info');
        }
        for (const r of reports) {
            const a = r.full_analysis;
            if (a?.kind !== 'meeting')
                continue;
            for (const person of a.responsibilities ?? [])
                for (const task of person.tasks ?? []) {
                    if (task.done || !String(task.task ?? '').trim())
                        continue;
                    add('task', `${task.task} (${person.participant})`, isIso(task.due) ? task.due : null, `/quotes/report/${r.id}`);
                }
        }
        for (const t of tasks)
            add('task', t.title, isIso(t.due_date) ? t.due_date : null, '/');
        for (const a of appts) {
            const d = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(a.starts_at));
            const h = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(a.starts_at));
            add('call', `Cita${a.meta?.subject ? `: ${a.meta.subject}` : ''} a las ${h}${a.status !== 'confirmed' ? ' (sin confirmar)' : ''}`, d, '/projects', 'soon');
        }
        let noInterest = null;
        let blocked = false;
        let lastContact = null;
        for (const conv of convs) {
            const cd = conv.contact_data ?? {};
            const web = String(conv.phone ?? '').startsWith('web:');
            if (cd._call_request && !cd._call_request.done_at)
                add('phone', `Llamarle por teléfono: ${cd._call_request.about || 'quiere que le llames'}${cd._call_request.when ? ` (${cd._call_request.when})` : ''}`, null, `/whatsapp?conv=${conv.id}`, 'soon');
            if (cd._followup?.state === 'notified')
                add('followup', 'Se le pasó información, se le hizo seguimiento y no ha contestado', null, `/whatsapp?conv=${conv.id}`, 'info');
            if (cd._handoff_at && Date.now() - Date.parse(cd._handoff_at) < 14 * 86400000)
                add('handoff', `El agente te lo pasó a ti: ${String(cd._handoff_msg ?? '').slice(0, 120)}`, null, `/whatsapp?conv=${conv.id}`, 'soon');
            if (cd._no_interest && (!noInterest || cd._no_interest.at > noInterest.at))
                noInterest = cd._no_interest;
            if (cd._blocked)
                blocked = true;
            if (conv.last_message_at && (!lastContact || conv.last_message_at > lastContact.at))
                lastContact = { at: conv.last_message_at, channel: web ? 'Chat de la web' : 'WhatsApp', text: String(conv.last_message ?? '').slice(0, 140) };
        }
        if (emails.length) {
            const e = emails[0];
            if (!lastContact || e.sent_at > lastContact.at)
                lastContact = { at: e.sent_at, channel: e.direction === 'in' ? 'Correo suyo' : 'Correo enviado', text: String(e.subject ?? '').slice(0, 140) };
            const lastManual = convs.map(cv => cv.last_message_at).filter(Boolean).sort().pop() ?? '';
            if (e.direction === 'in' && Date.now() - Date.parse(e.sent_at) < 14 * 86400000 && e.sent_at > lastManual)
                add('email', `Te escribió por correo el ${niceDate(e.sent_at)} y no consta respuesta: «${String(e.subject ?? '').slice(0, 90)}»`, null, '', 'soon');
        }
        const order = { late: 0, soon: 1, info: 2 };
        pending.sort((a, b) => order[a.severity] - order[b.severity] || (a.date ?? '9999').localeCompare(b.date ?? '9999'));
        const isStudent = enrollments.length > 0;
        const isProject = projects.length > 0;
        const type = isStudent && isProject ? 'both' : isStudent ? 'student' : isProject ? 'project' : 'contact';
        const custom = (c.custom_data ?? {});
        const status = STATUSES.includes(custom.status) ? custom.status : 'active';
        const openEnrollment = enrollments.find(e => e.state === 'upcoming' && !e.closed);
        const nextTraining = enrollments.find(e => e.state === 'upcoming');
        const lastTraining = enrollments.find(e => e.state === 'done');
        const urgent = pending.find(p => p.severity !== 'info');
        const noContact = status === 'active' ? ((await this.noContact(tenantId)).get(id) ?? null) : null;
        let headline;
        if (status === 'not_interested')
            headline = `No quiere la formación${custom.status_note ? `: ${custom.status_note}` : noInterest?.detail ? `: ${noInterest.detail}` : '.'}`;
        else if (status === 'frozen')
            headline = `Cliente congelado${custom.status_note ? `: ${custom.status_note}` : ': no hay que hacer nada con él por ahora.'}`;
        else if (openEnrollment)
            headline = `Alumno de «${openEnrollment.name}»${openEnrollment.start ? ` (empieza el ${niceDate(openEnrollment.start)})` : ''}. Para cerrar la matrícula falta ${openEnrollment.missing}.`;
        else if (nextTraining)
            headline = `Alumno de «${nextTraining.name}»${nextTraining.start ? `, que empieza el ${niceDate(nextTraining.start)}` : ''}. Matrícula cerrada: no le falta nada.`;
        else if (isProject && openProjects.length)
            headline = `Cliente de proyecto con ${openProjects.length} ${openProjects.length === 1 ? 'proyecto abierto' : 'proyectos abiertos'}${urgent ? `. Lo más urgente: ${urgent.text.charAt(0).toLowerCase()}${urgent.text.slice(1)}${urgent.date ? ` (${niceDate(urgent.date)})` : ''}.` : '. Nada urgente ahora mismo.'}`;
        else if (isStudent && lastTraining)
            headline = `Antiguo alumno: su última formación fue «${lastTraining.name}»${lastTraining.start ? ` (${niceDate(lastTraining.start)})` : ''}.${urgent ? ` Pendiente: ${urgent.text.charAt(0).toLowerCase()}${urgent.text.slice(1)}.` : ''}`;
        else if (isProject)
            headline = `Cliente de proyecto sin proyectos abiertos ahora mismo.${urgent ? ` Pendiente: ${urgent.text.charAt(0).toLowerCase()}${urgent.text.slice(1)}.` : ''}`;
        else
            headline = urgent ? `Todavía sin proyecto ni formación. Pendiente: ${urgent.text.charAt(0).toLowerCase()}${urgent.text.slice(1)}.` : 'Todavía sin proyecto ni formación, y sin nada pendiente.';
        if (noContact) {
            headline = `NO CONTACTO: no responde desde hace ${noContact.days} días (${noContact.attempts} ${noContact.attempts === 1 ? 'intento' : 'intentos'} por ${noContact.channels.join(' y ')}${noContact.last_reply ? `; su último mensaje fue el ${niceDate(noContact.last_reply)}` : '; nunca ha contestado'}). ${headline}`;
        }
        return {
            no_contact: noContact,
            type, status, status_note: custom.status_note ?? '', status_at: custom.status_at ?? null,
            headline, blocked,
            no_interest: noInterest ? { at: noInterest.at, about: noInterest.about ?? '', reason: noInterest.reason ?? '', detail: noInterest.detail ?? '' } : null,
            pending: pending.slice(0, 25), pending_total: pending.length,
            enrollments,
            facts: {
                currency: cur,
                invoiced: sum(live.filter(i => i.status !== 'draft')), collected: sum(paid), outstanding: sum(unpaid),
                invoices: live.length, quotes: invoices.filter(i => i.type === 'quote').length,
                projects_open: openProjects.length, projects_total: projects.length,
                trainings_done: enrollments.filter(e => e.state === 'done').length, trainings_upcoming: enrollments.filter(e => e.state === 'upcoming').length,
                reports: reports.filter(r => r.full_analysis?.kind === 'meeting').length,
                emails: emails.length,
                last_contact: lastContact, client_since: c.created_at ?? null,
            },
        };
    }
};
exports.ClientSummaryService = ClientSummaryService;
__decorate([
    (0, schedule_1.Cron)('0 30 8 * * 1', { timeZone: 'Europe/Madrid' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], ClientSummaryService.prototype, "weeklyNoContact", null);
exports.ClientSummaryService = ClientSummaryService = ClientSummaryService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient, notifications_service_1.NotificationsService])
], ClientSummaryService);
//# sourceMappingURL=client-summary.service.js.map