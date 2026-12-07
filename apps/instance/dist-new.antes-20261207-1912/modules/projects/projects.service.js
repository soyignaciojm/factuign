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
var ProjectsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProjectsService = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const notifications_service_1 = require("../notifications/notifications.service");
const supabase_service_1 = require("../../common/supabase.service");
const crypto_1 = require("crypto");
const training_history_1 = require("./training-history");
const systeme_mcp_service_1 = require("../systeme/systeme-mcp.service");
let ProjectsService = ProjectsService_1 = class ProjectsService {
    sb;
    notifications;
    systeme;
    logger = new common_1.Logger(ProjectsService_1.name);
    constructor(sb, notifications, systeme) {
        this.sb = sb;
        this.notifications = notifications;
        this.systeme = systeme;
    }
    async list(tenantId, q) {
        const byKind = ['client', 'training'].includes(q.kind) && (await this.hasKindColumns()) ? q.kind : null;
        return this.sb.paginate('projects', tenantId, { ...q, searchFields: ['name'] }, '*, client:clients(id,name,email,phone_whatsapp)', (query) => {
            let r = typeof q.client_id === 'string' && q.client_id ? query.eq('client_id', q.client_id) : query;
            if (byKind)
                r = r.eq('kind', byKind);
            return r;
        });
    }
    get(tenantId, id) {
        return this.sb.findOne('projects', id, tenantId, '*, client:clients(*)');
    }
    datesReady = null;
    async hasDateColumns() {
        if (this.datesReady)
            return true;
        const { error } = await this.sb.client.from('projects').select('start_date, end_date').limit(1);
        this.datesReady = !error;
        return this.datesReady;
    }
    async applyDates(payload) {
        const has = (k) => Object.prototype.hasOwnProperty.call(payload, k);
        if (!has('start_date') && !has('end_date'))
            return;
        const norm = (v) => { const s = String(v ?? '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
        const start = has('start_date') ? norm(payload.start_date) : undefined;
        const end = has('end_date') ? norm(payload.end_date) : undefined;
        if (start && end && end < start)
            throw new common_1.BadRequestException('La fecha de fin no puede ser anterior a la de inicio.');
        if (!(await this.hasDateColumns())) {
            delete payload.start_date;
            delete payload.end_date;
            if (start || end)
                throw new common_1.BadRequestException('Las fechas del proyecto todavía no se pueden guardar: falta ejecutar en Supabase la migración 026_project_dates.sql.');
            return;
        }
        if (start !== undefined)
            payload.start_date = start;
        if (end !== undefined)
            payload.end_date = end;
    }
    kindReady = null;
    async hasKindColumns() {
        if (this.kindReady)
            return true;
        const { error } = await this.sb.client.from('projects').select('kind, training').limit(1);
        this.kindReady = !error;
        return this.kindReady;
    }
    async applyKind(payload, isCreate, current) {
        const has = (k) => Object.prototype.hasOwnProperty.call(payload, k);
        if (has('client_id') && !payload.client_id)
            payload.client_id = null;
        if (!(await this.hasKindColumns())) {
            if (payload.kind === 'training')
                throw new common_1.BadRequestException('Los proyectos de formación todavía no están disponibles: falta ejecutar en Supabase la migración 030_project_kind_training.sql.');
            delete payload.kind;
            delete payload.training;
            if (isCreate && !payload.client_id)
                throw new common_1.BadRequestException('Elige el cliente del proyecto.');
            if (payload.client_id === null)
                delete payload.client_id;
            return;
        }
        if ((payload.kind ?? current?.kind) === 'training')
            payload.client_id = null;
        if (isCreate && (payload.kind ?? 'client') === 'client' && !payload.client_id)
            throw new common_1.BadRequestException('Elige el cliente del proyecto.');
        if (has('training')) {
            const t = (payload.training ?? {});
            const num = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
            const txt = (v, max) => String(v ?? '').trim().slice(0, max);
            payload.training = {
                modality: ['presencial', 'online', 'mixta'].includes(t.modality) ? t.modality : 'presencial',
                location: txt(t.location, 200), audience: txt(t.audience, 600), features: txt(t.features, 3000),
                price: num(t.price), capacity: Math.round(num(t.capacity)), attendees: Math.round(num(t.attendees)),
                signup_url: txt(t.signup_url, 400), agent_notes: txt(t.agent_notes, 3000),
                agent_enabled: t.agent_enabled !== false,
                agent_can_enroll: t.agent_can_enroll === true,
                stripe_pct: t.stripe_pct === undefined || t.stripe_pct === '' || t.stripe_pct === null ? 5.4 : Math.min(100, Math.max(0, num(t.stripe_pct))),
                stripe_fixed: t.stripe_fixed === undefined || t.stripe_fixed === '' || t.stripe_fixed === null ? 0.3 : Math.max(0, num(t.stripe_fixed)),
                systeme_course: Number(t.systeme_course?.id) > 0 ? { id: Number(t.systeme_course.id), name: txt(t.systeme_course.name, 200), url: /^https:\/\//.test(String(t.systeme_course.url ?? '')) ? txt(t.systeme_course.url, 300) : '' } : null,
                students: Array.isArray(current?.training?.students) ? current.training.students : [],
                expenses: (Array.isArray(t.expenses) ? t.expenses : [])
                    .map((e) => ({ concept: txt(e?.concept, 120), amount: num(e?.amount) })).filter((e) => e.concept || e.amount).slice(0, 50),
            };
        }
    }
    async create(tenantId, dto) {
        const sections = (dto.sections ?? []).map(s => ({ ...s, id: s.id ?? (0, crypto_1.randomUUID)(), status: s.status ?? 'pending' }));
        const total = sections.reduce((acc, s) => acc + (s.amount ?? 0), 0);
        const payload = { ...dto, tenant_id: tenantId, sections, total_amount: total };
        await this.applyDates(payload);
        await this.applyKind(payload, true);
        const created = await this.sb.create('projects', payload);
        await this.prepareCourse(payload);
        return created;
    }
    async update(tenantId, id, dto) {
        const payload = { ...dto };
        await this.applyDates(payload);
        const current = (await this.hasKindColumns())
            ? (await this.sb.client.from('projects').select('kind, training').eq('id', id).eq('tenant_id', tenantId).maybeSingle()).data
            : null;
        await this.applyKind(payload, false, current);
        if (dto.sections) {
            payload.sections = dto.sections.map(s => ({ ...s, id: s.id ?? (0, crypto_1.randomUUID)() }));
            payload.total_amount = dto.sections.reduce((a, s) => a + (s.amount ?? 0), 0);
        }
        const saved = await this.sb.update('projects', id, tenantId, payload);
        if (Number(payload.training?.systeme_course?.id) !== Number(current?.training?.systeme_course?.id))
            await this.prepareCourse(payload);
        return saved;
    }
    remove(tenantId, id) { return this.sb.remove('projects', id, tenantId); }
    async prepareCourse(payload) {
        const id = Number(payload.training?.systeme_course?.id);
        if (id > 0)
            await this.systeme.prepareCourseAccess(id).catch(() => undefined);
    }
    systemeCourses() {
        return this.systeme.listCourses().catch((e) => { throw new common_1.BadRequestException(`No se han podido leer los cursos de Systeme.io: ${e.message}`); });
    }
    async trainingsOverview(tenantId) {
        if (!(await this.hasKindColumns()))
            return [];
        const { data: projects } = await this.sb.client.from('projects')
            .select('id, name, status, start_date, end_date, sections, training, currency')
            .eq('tenant_id', tenantId).eq('kind', 'training').in('status', ['draft', 'active']);
        const list = (projects ?? []);
        if (!list.length)
            return [];
        const { data: invoices } = await this.sb.client.from('invoices')
            .select('project_id, client_id, status, total').eq('tenant_id', tenantId).eq('type', 'invoice').in('project_id', list.map(p => p.id));
        const num = (v) => Number(v) || 0;
        return list.map(p => {
            const t = p.training ?? {};
            const inv = (invoices ?? []).filter(i => i.project_id === p.id && i.status !== 'cancelled');
            const enrolled = Math.max(num(t.attendees), new Set([...(0, training_history_1.studentIds)(t), ...inv.map(i => i.client_id)]).size);
            const capacity = num(t.capacity);
            const price = num(t.price);
            const feeEach = price > 0 ? price * num(t.stripe_pct ?? 5.4) / 100 + num(t.stripe_fixed ?? 0.3) : 0;
            const expenses = (Array.isArray(t.expenses) ? t.expenses : []).reduce((a, e) => a + num(e?.amount), 0);
            const paid = inv.filter(i => i.status === 'paid');
            return {
                id: p.id, name: p.name, status: p.status, currency: p.currency ?? 'EUR',
                start: (0, training_history_1.trainingStart)(p).date, modality: t.modality ?? 'presencial', location: t.location ?? '',
                price, capacity, enrolled, remaining: capacity > 0 ? Math.max(0, capacity - enrolled) : null,
                paid: paid.length, pending: inv.length - paid.length,
                invoiced: inv.reduce((a, i) => a + num(i.total), 0), collected: paid.reduce((a, i) => a + num(i.total), 0),
                profit: (price - feeEach) * enrolled - expenses,
                course: t.systeme_course?.name ?? null,
            };
        }).sort((a, b) => (a.start ?? '9999').localeCompare(b.start ?? '9999'));
    }
    async trainingProject(tenantId, id) {
        if (!(await this.hasKindColumns()))
            throw new common_1.BadRequestException('Las formaciones todavía no están disponibles: falta ejecutar en Supabase la migración 030_project_kind_training.sql.');
        const { data } = await this.sb.client.from('projects').select('id, name, kind, training, currency').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
        if (!data)
            throw new common_1.BadRequestException('Proyecto no encontrado.');
        if (data.kind !== 'training')
            throw new common_1.BadRequestException('Este proyecto no es una formación.');
        return data;
    }
    async students(tenantId, id) {
        const project = await this.trainingProject(tenantId, id);
        const listed = Array.isArray(project.training?.students) ? project.training.students : [];
        const { data: invoices } = await this.sb.client.from('invoices')
            .select('id, invoice_number, status, total, currency, client_id, payment_link')
            .eq('tenant_id', tenantId).eq('project_id', id).eq('type', 'invoice').order('created_at', { ascending: true });
        const live = (invoices ?? []).filter(i => i.status !== 'cancelled');
        const ids = [...new Set([...(0, training_history_1.studentIds)(project.training), ...live.map(i => i.client_id)])].filter(Boolean);
        if (!ids.length)
            return [];
        const { data: clients } = await this.sb.client.from('clients').select('id, name, company, email, phone_whatsapp').eq('tenant_id', tenantId).in('id', ids);
        const byId = new Map((clients ?? []).map(c => [c.id, c]));
        return ids.filter(cid => byId.has(cid)).map(cid => ({
            client: byId.get(cid),
            added_at: listed.find(s => s?.client_id === cid)?.added_at ?? null,
            access_at: listed.find(s => s?.client_id === cid)?.access_at ?? null,
            access_error: listed.find(s => s?.client_id === cid)?.access_error ?? null,
            invoices: live.filter(i => i.client_id === cid),
        }));
    }
    async addStudent(tenantId, id, clientId) {
        const project = await this.trainingProject(tenantId, id);
        const { data: client } = await this.sb.client.from('clients').select('id').eq('id', clientId).eq('tenant_id', tenantId).maybeSingle();
        if (!client)
            throw new common_1.BadRequestException('Cliente no encontrado.');
        const students = Array.isArray(project.training?.students) ? project.training.students : [];
        if (!students.some(s => s?.client_id === clientId)) {
            students.push({ client_id: clientId, added_at: new Date().toISOString() });
            await this.sb.update('projects', id, tenantId, { training: { ...(project.training ?? {}), students } });
        }
        return this.students(tenantId, id);
    }
    async removeStudent(tenantId, id, clientId) {
        const project = await this.trainingProject(tenantId, id);
        const students = (Array.isArray(project.training?.students) ? project.training.students : []).filter((s) => s?.client_id !== clientId);
        await this.sb.update('projects', id, tenantId, { training: { ...(project.training ?? {}), students } });
        return this.students(tenantId, id);
    }
    async clientTrainings(tenantId, clientId) {
        if (!(await this.hasKindColumns()))
            return [];
        return (0, training_history_1.clientTrainingHistory)(this.sb.client, tenantId, clientId);
    }
    shouldWarn(days) {
        return [7, 3, 1, 0].includes(days) || (days < 0 && (-days === 1 || -days % 7 === 0));
    }
    async upcomingDeadlines(all = false) {
        if (!(await this.hasDateColumns()))
            return [];
        const { data, error } = await this.sb.client
            .from('projects').select('id, name, status, end_date, sections, client:clients(name)')
            .in('status', ['draft', 'active']);
        if (error)
            throw new common_1.BadRequestException(error.message);
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
        const daysTo = (iso) => Math.round((Date.parse(iso.slice(0, 10)) - Date.parse(today)) / 86400000);
        const keep = (d) => (all ? d <= 7 : this.shouldWarn(d));
        const items = [];
        for (const p of (data ?? [])) {
            if (p.end_date && keep(daysTo(p.end_date))) {
                items.push({ project_id: p.id, project: p.name, client: p.client?.name ?? '', what: 'Entrega del proyecto', date: p.end_date.slice(0, 10), days: daysTo(p.end_date) });
            }
            for (const s of Array.isArray(p.sections) ? p.sections : []) {
                if (!s?.due_date || ['completed', 'done'].includes(s.status))
                    continue;
                const d = daysTo(String(s.due_date));
                if (keep(d))
                    items.push({ project_id: p.id, project: p.name, client: p.client?.name ?? '', what: `Fase: ${s.name}${s.start_time ? ` (${String(s.start_time).slice(0, 5)}${s.end_time ? `–${String(s.end_time).slice(0, 5)}` : ''})` : ''}`, date: String(s.due_date).slice(0, 10), days: d });
            }
        }
        const { data: reports } = await this.sb.client.from('design_reports')
            .select('id, full_analysis, client:clients(name)').order('created_at', { ascending: false }).limit(80);
        const isIso = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
        for (const r of (reports ?? [])) {
            const a = r.full_analysis;
            if (a?.kind !== 'meeting')
                continue;
            const push = (what, date) => {
                const d = daysTo(date);
                if (d >= -7 && keep(d))
                    items.push({ project_id: '', project: a.title ?? 'Informe de reunión', client: r.client?.name ?? '', what, date, days: d, link: `/quotes/report/${r.id}` });
            };
            for (const p of a.responsibilities ?? [])
                for (const t of p.tasks ?? [])
                    if (!t.done && isIso(t.due))
                        push(`${t.task} (${p.participant})`, t.due);
            for (const n of a.next_dates ?? [])
                if (isIso(n.date))
                    push(n.what, n.date);
        }
        return items.sort((a, b) => a.days - b.days);
    }
    async sendDeadlineReminders() {
        try {
            const items = await this.upcomingDeadlines();
            if (!items.length)
                return;
            const { data: tenant } = await this.sb.client.from('tenants').select('name, email, primary_color').limit(1).maybeSingle();
            const to = process.env.LEAD_NOTIFY_EMAIL || tenant?.email;
            if (!to) {
                this.logger.warn('Avisos de entrega: sin email de destino');
                return;
            }
            const appUrl = (process.env.APP_URL ?? '').replace(/\/$/, '');
            await this.notifications.sendProjectDeadlinesEmail({ to, companyName: tenant?.name ?? '', primaryColor: tenant?.primary_color ?? undefined, appUrl, items });
            this.logger.log(`Avisos de entrega enviados: ${items.length}`);
        }
        catch (e) {
            this.logger.error(`Avisos de entrega: ${e.message}`);
        }
    }
};
exports.ProjectsService = ProjectsService;
__decorate([
    (0, schedule_1.Cron)('0 0 8 * * *', { timeZone: 'Europe/Madrid' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], ProjectsService.prototype, "sendDeadlineReminders", null);
exports.ProjectsService = ProjectsService = ProjectsService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService, notifications_service_1.NotificationsService, systeme_mcp_service_1.SystemeMcpService])
], ProjectsService);
//# sourceMappingURL=projects.service.js.map