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
var TicketsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.TicketsModule = exports.TicketsPortalController = exports.TicketsController = exports.TicketsService = void 0;
const common_1 = require("@nestjs/common");
const supabase_js_1 = require("@supabase/supabase-js");
const crypto_1 = require("crypto");
const supabase_provider_1 = require("../../config/supabase.provider");
const current_user_decorator_1 = require("../auth/decorators/current-user.decorator");
const public_decorator_1 = require("../auth/decorators/public.decorator");
const notifications_service_1 = require("../notifications/notifications.service");
const MISSING = 'Los tickets todavía no están disponibles: falta ejecutar en Supabase la migración 033_tickets.sql.';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let TicketsService = TicketsService_1 = class TicketsService {
    sb;
    notifications;
    logger = new common_1.Logger(TicketsService_1.name);
    ready = null;
    recent = new Map();
    constructor(sb, notifications) {
        this.sb = sb;
        this.notifications = notifications;
    }
    async isReady() {
        if (this.ready)
            return true;
        const { error } = await this.sb.from('tickets').select('id').limit(1);
        this.ready = !error;
        return this.ready;
    }
    text(v, max) { return String(v ?? '').replace(/\u0000/g, '').trim().slice(0, max); }
    message(from, author, text) {
        return { id: (0, crypto_1.randomBytes)(6).toString('hex'), from, author: this.text(author, 120), text, at: new Date().toISOString() };
    }
    throttle(clientId) {
        const now = Date.now();
        const list = (this.recent.get(clientId) ?? []).filter(t => now - t < 600000);
        if (list.length >= 8)
            throw new common_1.HttpException('Has enviado muchos mensajes seguidos. Espera unos minutos y vuelve a intentarlo.', 429);
        list.push(now);
        this.recent.set(clientId, list);
    }
    appUrl() { return String(process.env.APP_URL ?? '').replace(/\/$/, ''); }
    async notify(ticket, msg) {
        try {
            const { data: tenant } = await this.sb.from('tenants').select('name, email, primary_color').eq('id', ticket.tenant_id).maybeSingle();
            const { data: client } = await this.sb.from('clients').select('name, email').eq('id', ticket.client_id).maybeSingle();
            const toTeam = msg.from === 'client';
            const to = toTeam ? (process.env.LEAD_NOTIFY_EMAIL || tenant?.email) : client?.email;
            if (!to)
                return;
            await this.notifications.sendTicketEmail({
                to, toTeam, number: ticket.number, subject: ticket.subject, text: msg.text,
                clientName: client?.name ?? '', companyName: tenant?.name ?? '', primaryColor: tenant?.primary_color,
                link: toTeam ? `${this.appUrl()}/clients/${ticket.client_id}?ticket=${ticket.id}` : `${this.appUrl()}/portal/c/${ticket.client_id}?s=tickets`,
            });
        }
        catch (err) {
            this.logger.warn(`aviso de ticket: ${err.message}`);
        }
    }
    async list(tenantId, q) {
        if (!(await this.isReady()))
            return [];
        let r = this.sb.from('tickets').select('*, client:clients(id, name), project:projects(id, name)').eq('tenant_id', tenantId);
        if (q.client_id)
            r = r.eq('client_id', q.client_id);
        if (q.status && ['open', 'answered', 'closed'].includes(q.status))
            r = r.eq('status', q.status);
        const { data, error } = await r.order('updated_at', { ascending: false }).limit(200);
        if (error)
            throw new common_1.BadRequestException(error.message);
        return data ?? [];
    }
    async one(tenantId, id) {
        const { data } = await this.sb.from('tickets').select('*').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
        if (!data)
            throw new common_1.NotFoundException('Ticket no encontrado');
        return data;
    }
    async createByTeam(user, body) {
        if (!(await this.isReady()))
            throw new common_1.BadRequestException(MISSING);
        const subject = this.text(body?.subject, 200), text = this.text(body?.message, 4000);
        if (!subject || !text)
            throw new common_1.BadRequestException('Escribe el asunto y el mensaje.');
        const { data: client } = await this.sb.from('clients').select('id').eq('id', String(body?.client_id ?? '')).eq('tenant_id', user.tenantId).maybeSingle();
        if (!client)
            throw new common_1.BadRequestException('Cliente no encontrado.');
        const msg = this.message('team', user.email ?? 'Equipo', text);
        const { data, error } = await this.sb.from('tickets').insert({ tenant_id: user.tenantId, client_id: client.id, project_id: UUID.test(String(body?.project_id ?? '')) ? body.project_id : null, subject, status: 'answered', messages: [msg] }).select().single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        this.notify(data, msg);
        return data;
    }
    async replyByTeam(user, id, body) {
        const t = await this.one(user.tenantId, id);
        const text = this.text(body?.message, 4000);
        if (!text)
            throw new common_1.BadRequestException('Escribe la respuesta.');
        const msg = this.message('team', user.email ?? 'Equipo', text);
        const close = body?.close === true;
        const { data, error } = await this.sb.from('tickets').update({ messages: [...(t.messages ?? []), msg], status: close ? 'closed' : 'answered', closed_at: close ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq('id', id).select().single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        this.notify(data, msg);
        return data;
    }
    async setStatus(tenantId, id, status) {
        if (!['open', 'answered', 'closed'].includes(status))
            throw new common_1.BadRequestException('Estado no válido.');
        await this.one(tenantId, id);
        const { data, error } = await this.sb.from('tickets').update({ status, closed_at: status === 'closed' ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq('id', id).select().single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        return data;
    }
    async pending(tenantId) {
        if (!(await this.isReady()))
            return { ready: false, open: [], waiting_client: 0 };
        const { data } = await this.sb.from('tickets').select('id, number, subject, status, messages, updated_at, client_id, client:clients(id, name)').eq('tenant_id', tenantId).in('status', ['open', 'answered']).order('updated_at', { ascending: true }).limit(100);
        const rows = (data ?? []);
        return {
            ready: true,
            open: rows.filter(r => r.status === 'open').map(r => { const last = (r.messages ?? []).slice(-1)[0]; return { id: r.id, number: r.number, subject: r.subject, client_id: r.client_id, client: r.client?.name ?? '', last: String(last?.text ?? '').slice(0, 200), at: last?.at ?? r.updated_at }; }),
            waiting_client: rows.filter(r => r.status === 'answered').length,
        };
    }
    async portalClient(clientId) {
        if (!UUID.test(clientId))
            throw new common_1.NotFoundException('Cliente no encontrado');
        const { data } = await this.sb.from('clients').select('id, name, tenant_id').eq('id', clientId).maybeSingle();
        if (!data)
            throw new common_1.NotFoundException('Cliente no encontrado');
        return data;
    }
    forPortal(t) {
        return { id: t.id, number: t.number, subject: t.subject, status: t.status, created_at: t.created_at, updated_at: t.updated_at, project_id: t.project_id,
            messages: (t.messages ?? []).map(m => ({ id: m.id, from: m.from, text: m.text, at: m.at })) };
    }
    async portalList(clientId) {
        if (!(await this.isReady()))
            return { ready: false, tickets: [] };
        const c = await this.portalClient(clientId);
        const { data } = await this.sb.from('tickets').select('*').eq('client_id', c.id).order('updated_at', { ascending: false }).limit(100);
        return { ready: true, tickets: (data ?? []).map(t => this.forPortal(t)) };
    }
    async portalCreate(clientId, body) {
        if (!(await this.isReady()))
            throw new common_1.BadRequestException('El soporte no está disponible en este momento.');
        const c = await this.portalClient(clientId);
        const subject = this.text(body?.subject, 200), text = this.text(body?.message, 4000);
        if (!subject || !text)
            throw new common_1.BadRequestException('Escribe el asunto y el mensaje.');
        this.throttle(c.id);
        let projectId = null;
        if (UUID.test(String(body?.project_id ?? ''))) {
            const { data: p } = await this.sb.from('projects').select('id').eq('id', body.project_id).eq('client_id', c.id).maybeSingle();
            projectId = p?.id ?? null;
        }
        const msg = this.message('client', c.name, text);
        const { data, error } = await this.sb.from('tickets').insert({ tenant_id: c.tenant_id, client_id: c.id, project_id: projectId, subject, status: 'open', messages: [msg] }).select().single();
        if (error)
            throw new common_1.BadRequestException('No se ha podido crear el ticket.');
        this.notify(data, msg);
        return this.forPortal(data);
    }
    async portalReply(clientId, id, body) {
        if (!(await this.isReady()))
            throw new common_1.BadRequestException('El soporte no está disponible en este momento.');
        const c = await this.portalClient(clientId);
        if (!UUID.test(id))
            throw new common_1.NotFoundException('Ticket no encontrado');
        const { data: t } = await this.sb.from('tickets').select('*').eq('id', id).eq('client_id', c.id).maybeSingle();
        if (!t)
            throw new common_1.NotFoundException('Ticket no encontrado');
        const text = this.text(body?.message, 4000);
        if (!text)
            throw new common_1.BadRequestException('Escribe el mensaje.');
        this.throttle(c.id);
        const msg = this.message('client', c.name, text);
        const { data, error } = await this.sb.from('tickets').update({ messages: [...(t.messages ?? []), msg], status: 'open', closed_at: null, updated_at: new Date().toISOString() }).eq('id', id).select().single();
        if (error)
            throw new common_1.BadRequestException('No se ha podido enviar el mensaje.');
        this.notify(data, msg);
        return this.forPortal(data);
    }
    async portalProjects(clientId) {
        const c = await this.portalClient(clientId);
        const { data } = await this.sb.from('projects').select('*').eq('client_id', c.id).order('created_at', { ascending: false });
        const projects = (data ?? []).filter(p => p.kind !== 'training' && p.status !== 'cancelled').map(p => {
            const sections = (Array.isArray(p.sections) ? p.sections : []).filter((s) => s?.status !== 'cancelled')
                .map((s) => ({ name: String(s?.name ?? ''), status: ['pending', 'in_progress', 'completed'].includes(s?.status) ? s.status : 'pending', due_date: s?.due_date ?? null }));
            const done = sections.filter((s) => s.status === 'completed').length;
            return { id: p.id, name: p.name, status: p.status, start_date: p.start_date ?? null, end_date: p.end_date ?? null,
                progress: sections.length ? Math.round((done / sections.length) * 100) : (p.status === 'completed' ? 100 : 0), done, total: sections.length,
                in_progress: sections.filter((s) => s.status === 'in_progress').length, sections };
        });
        return { projects };
    }
};
exports.TicketsService = TicketsService;
exports.TicketsService = TicketsService = TicketsService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient, notifications_service_1.NotificationsService])
], TicketsService);
let TicketsController = class TicketsController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    pending(u) { return this.svc.pending(u.tenantId); }
    async list(u, q) { return { ready: await this.svc.isReady(), tickets: await this.svc.list(u.tenantId, q ?? {}) }; }
    create(u, body) { return this.svc.createByTeam(u, body); }
    reply(u, id, body) { return this.svc.replyByTeam(u, id, body); }
    status(u, id, body) { return this.svc.setStatus(u.tenantId, id, String(body?.status ?? '')); }
};
exports.TicketsController = TicketsController;
__decorate([
    (0, common_1.Get)('pending'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], TicketsController.prototype, "pending", null);
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], TicketsController.prototype, "list", null);
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], TicketsController.prototype, "create", null);
__decorate([
    (0, common_1.Post)(':id/reply'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], TicketsController.prototype, "reply", null);
__decorate([
    (0, common_1.Put)(':id'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], TicketsController.prototype, "status", null);
exports.TicketsController = TicketsController = __decorate([
    (0, common_1.Controller)('tickets'),
    __metadata("design:paramtypes", [TicketsService])
], TicketsController);
let TicketsPortalController = class TicketsPortalController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    projects(c) { return this.svc.portalProjects(c); }
    list(c) { return this.svc.portalList(c); }
    create(c, body) { return this.svc.portalCreate(c, body); }
    reply(c, id, body) { return this.svc.portalReply(c, id, body); }
};
exports.TicketsPortalController = TicketsPortalController;
__decorate([
    (0, common_1.Get)('projects'),
    (0, public_decorator_1.Public)(),
    __param(0, (0, common_1.Param)('clientId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], TicketsPortalController.prototype, "projects", null);
__decorate([
    (0, common_1.Get)('tickets'),
    (0, public_decorator_1.Public)(),
    __param(0, (0, common_1.Param)('clientId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], TicketsPortalController.prototype, "list", null);
__decorate([
    (0, common_1.Post)('tickets'),
    (0, public_decorator_1.Public)(),
    __param(0, (0, common_1.Param)('clientId')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], TicketsPortalController.prototype, "create", null);
__decorate([
    (0, common_1.Post)('tickets/:id/reply'),
    (0, public_decorator_1.Public)(),
    __param(0, (0, common_1.Param)('clientId')),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", void 0)
], TicketsPortalController.prototype, "reply", null);
exports.TicketsPortalController = TicketsPortalController = __decorate([
    (0, common_1.Controller)('portal/c/:clientId'),
    __metadata("design:paramtypes", [TicketsService])
], TicketsPortalController);
let TicketsModule = class TicketsModule {
};
exports.TicketsModule = TicketsModule;
exports.TicketsModule = TicketsModule = __decorate([
    (0, common_1.Module)({ controllers: [TicketsController, TicketsPortalController], providers: [TicketsService, supabase_provider_1.SupabaseAdminProvider], exports: [TicketsService] })
], TicketsModule);
//# sourceMappingURL=tickets.module.js.map