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
exports.ReportsController = void 0;
const common_1 = require("@nestjs/common");
const meeting_report_1 = require("./meeting-report");
const notifications_service_1 = require("../notifications/notifications.service");
const supabase_js_1 = require("@supabase/supabase-js");
const reports_service_1 = require("./reports.service");
const report_pdf_service_1 = require("./report-pdf.service");
const report_dto_1 = require("./dto/report.dto");
const current_user_decorator_1 = require("../auth/decorators/current-user.decorator");
const supabase_provider_1 = require("../../config/supabase.provider");
let ReportsController = class ReportsController {
    svc;
    pdf;
    client;
    notifications;
    constructor(svc, pdf, client, notifications) {
        this.svc = svc;
        this.pdf = pdf;
        this.client = client;
        this.notifications = notifications;
    }
    analyze(u, dto) { return this.svc.analyze(u.tenantId, dto); }
    generateQuestions(u, body) { return this.svc.generateQuestions(u.tenantId, body); }
    async executivePdf(u, body) {
        const { data: tenant } = await this.client.from('tenants').select('*').eq('id', u.tenantId).single();
        let clientName = body.client_name ?? '';
        if (!clientName && body.client_id) {
            const { data: c } = await this.client.from('clients').select('name').eq('id', body.client_id).single();
            clientName = c?.name ?? '';
        }
        const buffer = await this.pdf.generateExecutiveReport({ ...body, client_name: clientName }, tenant);
        const isPdf = buffer[0] === 0x25 && buffer[1] === 0x50;
        return {
            data: buffer.toString('base64'),
            mimeType: isPdf ? 'application/pdf' : 'text/html',
            filename: `informe-ejecutivo.${isPdf ? 'pdf' : 'html'}`,
        };
    }
    createMeeting(u, body) { return this.svc.createMeetingReport(u.tenantId, body ?? {}); }
    updateMeeting(u, id, body) { return this.svc.updateMeetingReport(u.tenantId, id, body ?? {}); }
    setMeetingTask(u, id, body) { return this.svc.setMeetingTaskDone(u.tenantId, id, body ?? {}); }
    async sendMeeting(u, id, body) {
        const report = await this.svc.get(u.tenantId, id);
        if (report?.full_analysis?.kind !== 'meeting')
            throw new common_1.BadRequestException('Este informe no es un informe de reunión');
        const to = [...new Set((Array.isArray(body?.to) ? body.to : String(body?.to ?? '').split(/[,;\s]+/))
                .map((e) => String(e ?? '').trim().toLowerCase()).filter(Boolean))];
        if (!to.length)
            throw new common_1.BadRequestException('Indica al menos un correo de destino.');
        const bad = to.filter(e => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
        if (bad.length)
            throw new common_1.BadRequestException(`Dirección no válida: ${bad.join(', ')}`);
        if (to.length > 20)
            throw new common_1.BadRequestException('Máximo 20 destinatarios por envío.');
        const { data: tenant } = await this.client.from('tenants').select('name, logo_url, primary_color').eq('id', u.tenantId).single();
        const buffer = await this.pdf.renderHtml((0, meeting_report_1.meetingHtml)(report.full_analysis, tenant ?? {}, report.client?.name));
        const isPdf = buffer[0] === 0x25 && buffer[1] === 0x50;
        const result = await this.notifications.sendMeetingReportEmail({
            to, report: report.full_analysis, message: String(body?.message ?? '').slice(0, 3000),
            primaryColor: tenant?.primary_color ?? undefined,
            pdf: isPdf ? buffer : undefined,
        });
        if (!result.ok)
            throw new common_1.BadRequestException(result.error ?? 'No se ha podido enviar el correo.');
        const sent = [...(report.full_analysis.sent ?? []), { at: new Date().toISOString(), to }].slice(-20);
        await this.client.from('design_reports').update({ full_analysis: { ...report.full_analysis, sent } }).eq('id', id).eq('tenant_id', u.tenantId);
        return { ok: true, sent_to: to, with_pdf: isPdf };
    }
    async meetingPdf(u, id) {
        const report = await this.svc.get(u.tenantId, id);
        if (report?.full_analysis?.kind !== 'meeting')
            throw new common_1.BadRequestException('Este informe no es un informe de reunión');
        const { data: tenant } = await this.client.from('tenants').select('name, logo_url, primary_color').eq('id', u.tenantId).single();
        const buffer = await this.pdf.renderHtml((0, meeting_report_1.meetingHtml)(report.full_analysis, tenant ?? {}, report.client?.name));
        const isPdf = buffer[0] === 0x25 && buffer[1] === 0x50;
        const name = String(report.full_analysis.title || 'reunion').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
        return { data: buffer.toString('base64'), mimeType: isPdf ? 'application/pdf' : 'text/html', filename: `informe-${name || 'reunion'}.${isPdf ? 'pdf' : 'html'}` };
    }
    list(u, q) { return this.svc.list(u.tenantId, q); }
    get(u, id) { return this.svc.get(u.tenantId, id); }
    create(u, dto) { return this.svc.create(u.tenantId, dto); }
    update(u, id, dto) { return this.svc.update(u.tenantId, id, dto); }
    convert(u, id) { return this.svc.convertToQuote(u.tenantId, id); }
    remove(u, id) { return this.svc.remove(u.tenantId, id); }
};
exports.ReportsController = ReportsController;
__decorate([
    (0, common_1.Post)('analyze'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, report_dto_1.AnalyzeTranscriptionDto]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "analyze", null);
__decorate([
    (0, common_1.Post)('questions'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "generateQuestions", null);
__decorate([
    (0, common_1.Post)('executive-pdf'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ReportsController.prototype, "executivePdf", null);
__decorate([
    (0, common_1.Post)('meeting'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "createMeeting", null);
__decorate([
    (0, common_1.Put)('meeting/:id'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "updateMeeting", null);
__decorate([
    (0, common_1.Put)('meeting/:id/task'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "setMeetingTask", null);
__decorate([
    (0, common_1.Post)('meeting/:id/send'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", Promise)
], ReportsController.prototype, "sendMeeting", null);
__decorate([
    (0, common_1.Get)('meeting/:id/pdf'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], ReportsController.prototype, "meetingPdf", null);
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "list", null);
__decorate([
    (0, common_1.Get)(':id'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "get", null);
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, report_dto_1.CreateReportDto]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "create", null);
__decorate([
    (0, common_1.Put)(':id'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, report_dto_1.UpdateReportDto]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "update", null);
__decorate([
    (0, common_1.Post)(':id/convert'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "convert", null);
__decorate([
    (0, common_1.Delete)(':id'),
    (0, common_1.HttpCode)(204),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "remove", null);
exports.ReportsController = ReportsController = __decorate([
    (0, common_1.Controller)('reports'),
    __param(2, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [reports_service_1.ReportsService,
        report_pdf_service_1.ReportPdfService,
        supabase_js_1.SupabaseClient,
        notifications_service_1.NotificationsService])
], ReportsController);
//# sourceMappingURL=reports.controller.js.map