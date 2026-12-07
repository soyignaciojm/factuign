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
exports.TasksModule = exports.TasksController = exports.TasksService = void 0;
const common_1 = require("@nestjs/common");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const current_user_decorator_1 = require("../auth/decorators/current-user.decorator");
const MISSING = 'Las tareas sueltas todavía no están disponibles: falta ejecutar en Supabase la migración 027_tasks.sql.';
let TasksService = class TasksService {
    sb;
    ready = null;
    constructor(sb) {
        this.sb = sb;
    }
    async isReady() {
        if (this.ready)
            return true;
        const { error } = await this.sb.from('tasks').select('id').limit(1);
        this.ready = !error;
        return this.ready;
    }
    clean(body) {
        const out = {};
        if (body.title !== undefined) {
            const title = String(body.title ?? '').trim().slice(0, 300);
            if (!title)
                throw new common_1.BadRequestException('Escribe qué hay que hacer.');
            out.title = title;
        }
        if (body.notes !== undefined)
            out.notes = String(body.notes ?? '').trim().slice(0, 2000) || null;
        if (body.due_date !== undefined)
            out.due_date = /^\d{4}-\d{2}-\d{2}$/.test(String(body.due_date ?? '')) ? body.due_date : null;
        if (body.due_time !== undefined)
            out.due_time = /^\d{2}:\d{2}/.test(String(body.due_time ?? '')) ? String(body.due_time).slice(0, 5) : null;
        if (body.client_id !== undefined)
            out.client_id = body.client_id || null;
        if (body.project_id !== undefined)
            out.project_id = body.project_id || null;
        return out;
    }
    async list(tenantId) {
        if (!(await this.isReady()))
            return [];
        const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
        const { data, error } = await this.sb.from('tasks').select('*, client:clients(id, name), project:projects(id, name)')
            .eq('tenant_id', tenantId).or(`done_at.is.null,done_at.gte.${weekAgo}`)
            .order('due_date', { ascending: true, nullsFirst: false }).order('created_at', { ascending: true });
        if (error)
            throw new common_1.BadRequestException(error.message);
        return data ?? [];
    }
    async create(tenantId, body) {
        if (!(await this.isReady()))
            throw new common_1.BadRequestException(MISSING);
        const row = this.clean(body ?? {});
        if (!row.title)
            throw new common_1.BadRequestException('Escribe qué hay que hacer.');
        const { data, error } = await this.sb.from('tasks').insert({ ...row, tenant_id: tenantId }).select().single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        return data;
    }
    async update(tenantId, id, body) {
        if (!(await this.isReady()))
            throw new common_1.BadRequestException(MISSING);
        const row = this.clean(body ?? {});
        if (body?.done !== undefined)
            row.done_at = body.done ? new Date().toISOString() : null;
        const { data, error } = await this.sb.from('tasks').update(row).eq('id', id).eq('tenant_id', tenantId).select().maybeSingle();
        if (error)
            throw new common_1.BadRequestException(error.message);
        if (!data)
            throw new common_1.NotFoundException('Tarea no encontrada');
        return data;
    }
    async remove(tenantId, id) {
        if (!(await this.isReady()))
            throw new common_1.BadRequestException(MISSING);
        const { error } = await this.sb.from('tasks').delete().eq('id', id).eq('tenant_id', tenantId);
        if (error)
            throw new common_1.BadRequestException(error.message);
        return { ok: true };
    }
};
exports.TasksService = TasksService;
exports.TasksService = TasksService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient])
], TasksService);
let TasksController = class TasksController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    async list(u) { return { ready: await this.svc.isReady(), tasks: await this.svc.list(u.tenantId) }; }
    create(u, body) { return this.svc.create(u.tenantId, body); }
    update(u, id, body) { return this.svc.update(u.tenantId, id, body); }
    remove(u, id) { return this.svc.remove(u.tenantId, id); }
};
exports.TasksController = TasksController;
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], TasksController.prototype, "list", null);
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], TasksController.prototype, "create", null);
__decorate([
    (0, common_1.Put)(':id'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], TasksController.prototype, "update", null);
__decorate([
    (0, common_1.Delete)(':id'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], TasksController.prototype, "remove", null);
exports.TasksController = TasksController = __decorate([
    (0, common_1.Controller)('tasks'),
    __metadata("design:paramtypes", [TasksService])
], TasksController);
let TasksModule = class TasksModule {
};
exports.TasksModule = TasksModule;
exports.TasksModule = TasksModule = __decorate([
    (0, common_1.Module)({ controllers: [TasksController], providers: [TasksService, supabase_provider_1.SupabaseAdminProvider], exports: [TasksService] })
], TasksModule);
//# sourceMappingURL=tasks.module.js.map