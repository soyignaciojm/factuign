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
exports.AdminConfigController = void 0;
const common_1 = require("@nestjs/common");
const admin_config_service_1 = require("./admin-config.service");
const config_dto_1 = require("./dto/config.dto");
const roles_decorator_1 = require("../auth/decorators/roles.decorator");
const types_1 = require("../auth/types");
let AdminConfigController = class AdminConfigController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    status() { return this.svc.getIntegrationsStatus(); }
    saveStripe(dto) { return this.svc.saveStripeConfig(dto); }
    saveYCloud(dto) { return this.svc.saveYCloudConfig(dto); }
    saveSysteme(dto) { return this.svc.saveSystemeConfig(dto); }
    saveSmtp(dto) { return this.svc.saveSmtpConfig(dto); }
    testStripe(body) { return this.svc.testStripe(body.secret_key); }
    testYCloud(body) { return this.svc.testYCloud(body.api_key); }
    testSysteme(body) { return this.svc.testSysteme(body?.mcp_key); }
    testSmtp(body) {
        return this.svc.testSmtp(body);
    }
    saveOpenAI(body) { return this.svc.saveOpenAIConfig(body); }
    testOpenAI(body) { return this.svc.testOpenAI(body.api_key); }
    saveGoogleCalendar(body) {
        return this.svc.saveGoogleCalendarConfig(body);
    }
    getAIPrompt() { return this.svc.getAIPromptConfig(); }
    saveAIPrompt(body) {
        return this.svc.saveAIPromptConfig(body);
    }
    getNumbering() {
        return { credit_note_prefix: process.env.CREDIT_NOTE_PREFIX || 'R' };
    }
    saveNumbering(body) {
        const vars = {};
        if (body.credit_note_prefix)
            vars.CREDIT_NOTE_PREFIX = body.credit_note_prefix;
        return this.svc.updateEnvVars(vars).then(() => ({ ok: true }));
    }
    getPdfTemplate() { return { template: this.svc.getPdfTemplate() }; }
    savePdfTemplate(body) {
        this.svc.savePdfTemplate(body.template);
        return { ok: true };
    }
    getReportExample() { return { content: this.svc.getReportExample() }; }
    saveReportExample(body) {
        this.svc.saveReportExample(body.content);
        return { ok: true };
    }
};
exports.AdminConfigController = AdminConfigController;
__decorate([
    (0, common_1.Get)('status'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "status", null);
__decorate([
    (0, common_1.Post)('stripe'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [config_dto_1.StripeConfigDto]),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "saveStripe", null);
__decorate([
    (0, common_1.Post)('ycloud'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [config_dto_1.YCloudConfigDto]),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "saveYCloud", null);
__decorate([
    (0, common_1.Post)('systeme'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [config_dto_1.SystemeConfigDto]),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "saveSysteme", null);
__decorate([
    (0, common_1.Post)('smtp'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [config_dto_1.SmtpConfigDto]),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "saveSmtp", null);
__decorate([
    (0, common_1.Post)('test/stripe'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "testStripe", null);
__decorate([
    (0, common_1.Post)('test/ycloud'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "testYCloud", null);
__decorate([
    (0, common_1.Post)('test/systeme'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "testSysteme", null);
__decorate([
    (0, common_1.Post)('test/smtp'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "testSmtp", null);
__decorate([
    (0, common_1.Post)('openai'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "saveOpenAI", null);
__decorate([
    (0, common_1.Post)('test/openai'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "testOpenAI", null);
__decorate([
    (0, common_1.Post)('google-calendar'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "saveGoogleCalendar", null);
__decorate([
    (0, common_1.Get)('ai-prompt'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "getAIPrompt", null);
__decorate([
    (0, common_1.Put)('ai-prompt'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "saveAIPrompt", null);
__decorate([
    (0, common_1.Get)('numbering'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "getNumbering", null);
__decorate([
    (0, common_1.Put)('numbering'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "saveNumbering", null);
__decorate([
    (0, common_1.Get)('pdf-template'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "getPdfTemplate", null);
__decorate([
    (0, common_1.Put)('pdf-template'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "savePdfTemplate", null);
__decorate([
    (0, common_1.Get)('report-example'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "getReportExample", null);
__decorate([
    (0, common_1.Put)('report-example'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AdminConfigController.prototype, "saveReportExample", null);
exports.AdminConfigController = AdminConfigController = __decorate([
    (0, common_1.Controller)('admin/config'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __metadata("design:paramtypes", [admin_config_service_1.AdminConfigService])
], AdminConfigController);
//# sourceMappingURL=admin-config.controller.js.map