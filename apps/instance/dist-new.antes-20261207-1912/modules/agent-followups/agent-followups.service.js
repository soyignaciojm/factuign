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
var AgentFollowupsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentFollowupsService = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const ycloud_provider_service_1 = require("../whatsapp/ycloud-provider.service");
const followup_templates_util_1 = require("./followup-templates.util");
let AgentFollowupsService = AgentFollowupsService_1 = class AgentFollowupsService {
    sb;
    ycloud;
    logger = new common_1.Logger(AgentFollowupsService_1.name);
    constructor(sb, ycloud) {
        this.sb = sb;
        this.ycloud = ycloud;
    }
    async createSeedTemplates() {
        const created = [];
        const errors = {};
        for (const def of followup_templates_util_1.FOLLOWUP_TEMPLATES) {
            try {
                await this.ycloud.createTemplate({
                    name: def.name, category: def.category, language: def.language,
                    components: (0, followup_templates_util_1.templateComponents)(def),
                });
                created.push(def.name);
            }
            catch (err) {
                errors[def.name] = err.response?.data?.error?.message ?? err.message;
            }
        }
        return { created, errors };
    }
    async templatesStatus() {
        let items = [];
        try {
            items = await this.ycloud.listTemplates();
        }
        catch { }
        return followup_templates_util_1.FOLLOWUP_TEMPLATES.map(def => {
            const t = items.find(x => x.name === def.name);
            return { name: def.name, label: def.label, status: t?.status ?? 'NOT_CREATED' };
        });
    }
    async scheduleFor(tenantId, clientId, conversationId) {
        const { data: tenant } = await this.sb.from('tenants')
            .select('agent_followup_enabled, agent_followup_steps').eq('id', tenantId).single();
        if (!tenant || !tenant.agent_followup_enabled)
            return;
        const steps = tenant.agent_followup_steps ?? [];
        if (!steps.length)
            return;
        const { count } = await this.sb.from('agent_followup_tasks')
            .select('id', { count: 'exact', head: true })
            .eq('client_id', clientId).eq('status', 'pending');
        if ((count ?? 0) > 0)
            return;
        const now = Date.now();
        const rows = steps.map((s, i) => ({
            tenant_id: tenantId, client_id: clientId, conversation_id: conversationId,
            step_index: i, template_name: s.template_name,
            run_at: new Date(now + (s.delay_hours ?? 24) * 3_600_000).toISOString(),
            status: 'pending',
        }));
        await this.sb.from('agent_followup_tasks').insert(rows);
    }
    async cancelFor(clientId) {
        await this.sb.from('agent_followup_tasks')
            .update({ status: 'cancelled' }).eq('client_id', clientId).eq('status', 'pending');
    }
    async drain() {
        const { data: due } = await this.sb.from('agent_followup_tasks')
            .select('id, tenant_id, client_id, template_name')
            .eq('status', 'pending').lte('run_at', new Date().toISOString())
            .order('run_at', { ascending: true }).limit(50);
        if (!due?.length)
            return;
        for (const task of due) {
            const { data: claimed } = await this.sb.from('agent_followup_tasks')
                .update({ status: 'running' }).eq('id', task.id).eq('status', 'pending').select('id').maybeSingle();
            if (!claimed)
                continue;
            try {
                const { data: client } = await this.sb.from('clients')
                    .select('name, phone_whatsapp').eq('id', task.client_id).single();
                if (!client?.phone_whatsapp) {
                    await this.mark(task.id, 'failed');
                    continue;
                }
                const firstName = (client.name ?? '').split(' ')[0] || 'Hola';
                await this.ycloud.sendTemplate(client.phone_whatsapp, task.template_name, [firstName]);
                await this.mark(task.id, 'sent');
            }
            catch (err) {
                this.logger.error(`followup ${task.id} (${task.template_name}): ${err.response?.data?.error?.message ?? err.message}`);
                await this.mark(task.id, 'failed');
            }
        }
    }
    async mark(id, status) {
        await this.sb.from('agent_followup_tasks').update({ status }).eq('id', id);
    }
};
exports.AgentFollowupsService = AgentFollowupsService;
__decorate([
    (0, schedule_1.Cron)('0 * * * * *'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AgentFollowupsService.prototype, "drain", null);
exports.AgentFollowupsService = AgentFollowupsService = AgentFollowupsService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __param(1, (0, common_1.Inject)((0, common_1.forwardRef)(() => ycloud_provider_service_1.YCloudProviderService))),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient,
        ycloud_provider_service_1.YCloudProviderService])
], AgentFollowupsService);
//# sourceMappingURL=agent-followups.service.js.map