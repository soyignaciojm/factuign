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
Object.defineProperty(exports, "__esModule", { value: true });
exports.ClientsService = void 0;
const common_1 = require("@nestjs/common");
const supabase_service_1 = require("../../common/supabase.service");
const client_summary_service_1 = require("./client-summary.service");
let ClientsService = class ClientsService {
    sb;
    summaries;
    constructor(sb, summaries) {
        this.sb = sb;
        this.summaries = summaries;
    }
    async segments(tenantId) {
        const projects = new Map();
        const trainings = new Map();
        const add = (m, id, name) => { if (id)
            m.set(id, [...new Set([...(m.get(id) ?? []), name])]); };
        let { data: rows, error } = await this.sb.client.from('projects').select('id, name, client_id, kind, training').eq('tenant_id', tenantId);
        if (error)
            rows = (await this.sb.client.from('projects').select('id, name, client_id').eq('tenant_id', tenantId)).data;
        const formations = (rows ?? []).filter(p => p.kind === 'training');
        for (const p of (rows ?? [])) {
            if (p.kind === 'training')
                for (const s of Array.isArray(p.training?.students) ? p.training.students : [])
                    add(trainings, s?.client_id, p.name);
            else
                add(projects, p.client_id, p.name);
        }
        if (formations.length) {
            const { data: inv } = await this.sb.client.from('invoices').select('client_id, project_id, status')
                .eq('tenant_id', tenantId).eq('type', 'invoice').in('project_id', formations.map(f => f.id));
            for (const i of (inv ?? []))
                if (i.status !== 'cancelled')
                    add(trainings, i.client_id, formations.find(f => f.id === i.project_id)?.name ?? 'Formación');
        }
        return { projects, trainings };
    }
    async list(tenantId, q) {
        const tagIds = typeof q.tags === 'string' && q.tags.length > 0 ? q.tags.split(',') : undefined;
        const seg = await this.segments(tenantId);
        const segment = ['project', 'training', 'none', 'no_contact'].includes(q.segment) ? q.segment : '';
        const silent = new Map((await this.summaries.noContactClients(tenantId).catch(() => [])).map(c => [c.id, c]));
        const decorate = (res) => ({
            ...res,
            data: (res.data ?? []).map((c) => ({ ...c, client_projects: seg.projects.get(c.id) ?? [], client_trainings: seg.trainings.get(c.id) ?? [], no_contact: silent.has(c.id) ? { days: silent.get(c.id).days, attempts: silent.get(c.id).attempts } : null })),
            counts: { project: seg.projects.size, training: seg.trainings.size, no_contact: silent.size },
        });
        const empty = () => decorate({ data: [], total: 0, page: q.page ?? 1, limit: q.limit ?? 20 });
        let clientIds;
        if (tagIds) {
            const { data: matches } = await this.sb.client.from('crm_client_tags').select('client_id').in('tag_id', tagIds);
            clientIds = [...new Set((matches ?? []).map((m) => m.client_id))];
            if (clientIds.length === 0)
                return empty();
        }
        const inSegment = segment === 'project' ? [...seg.projects.keys()] : segment === 'training' ? [...seg.trainings.keys()] : segment === 'no_contact' ? [...silent.keys()] : undefined;
        if (inSegment) {
            clientIds = clientIds ? clientIds.filter(id => inSegment.includes(id)) : inSegment;
            if (clientIds.length === 0)
                return empty();
        }
        const others = segment === 'none' ? [...new Set([...seg.projects.keys(), ...seg.trainings.keys()])] : [];
        return decorate(await this.sb.paginate('clients', tenantId, { ...q, searchFields: ['name', 'email', 'company'] }, '*', query => {
            let r = clientIds ? query.in('id', clientIds) : query;
            if (others.length)
                r = r.not('id', 'in', `(${others.join(',')})`);
            return r;
        }));
    }
    get(tenantId, id) {
        return this.sb.findOne('clients', id, tenantId);
    }
    create(tenantId, dto) {
        return this.sb.create('clients', { ...dto, tenant_id: tenantId });
    }
    update(tenantId, id, dto) {
        return this.sb.update('clients', id, tenantId, dto);
    }
    remove(tenantId, id) {
        return this.sb.remove('clients', id, tenantId);
    }
};
exports.ClientsService = ClientsService;
exports.ClientsService = ClientsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService, client_summary_service_1.ClientSummaryService])
], ClientsService);
//# sourceMappingURL=clients.service.js.map