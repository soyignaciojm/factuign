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
exports.WhatsappInboxController = void 0;
const systeme_pipelines_1 = require("../systeme/systeme-pipelines");
const common_1 = require("@nestjs/common");
const roles_decorator_1 = require("../auth/decorators/roles.decorator");
const types_1 = require("../auth/types");
const whatsapp_inbox_service_1 = require("./whatsapp-inbox.service");
const campaigns_service_1 = require("./campaigns.service");
const current_user_decorator_1 = require("../auth/decorators/current-user.decorator");
const public_decorator_1 = require("../auth/decorators/public.decorator");
let WhatsappInboxController = class WhatsappInboxController {
    svc;
    campaigns;
    constructor(svc, campaigns) {
        this.svc = svc;
        this.campaigns = campaigns;
    }
    listConversations(u) {
        return this.svc.listConversations(u.tenantId);
    }
    startConversation(u, body) {
        return this.svc.getOrCreateConversation(u.tenantId, body.phone, body.client_id);
    }
    conversationCampaigns(u, id) {
        return this.campaigns.pendingForConversation(u.tenantId, id);
    }
    conversationClosed(u, id, body) {
        return this.campaigns.closeFromConversation(u.tenantId, id, body?.contact_id, body?.value);
    }
    linkClient(u, id, body) {
        return this.svc.linkClient(u.tenantId, id, body.client_id);
    }
    convertToClient(u, id, body) {
        return this.svc.convertToClient(u.tenantId, id, body);
    }
    pipelines() { return systeme_pipelines_1.LEAD_PIPELINES.map(p => ({ key: p.key, label: p.label, tag: p.tag, when: p.when })); }
    async updateContactData(u, id, body) {
        try {
            return await this.svc.updateContactData(u.tenantId, id, body ?? {});
        }
        catch (e) {
            throw new common_1.BadRequestException(e.message);
        }
    }
    getMessages(u, id) {
        return this.svc.getMessages(u.tenantId, id);
    }
    sendText(u, id, body) {
        return this.svc.sendText(u.tenantId, id, body.text);
    }
    sendTemplate(u, id, body) {
        return this.svc.sendTemplate(u.tenantId, id, body.template_name, body.params ?? []);
    }
    sendMedia(u, id, body) {
        return this.svc.sendMedia(u.tenantId, id, body.type, body.media_url, body.caption);
    }
    callDone(u, id) {
        return this.svc.markCallDone(u.tenantId, id);
    }
    removeConversation(u, id) {
        return this.svc.deleteConversation(u.tenantId, id);
    }
    toggleAiAgent(u, id, body) {
        return this.svc.toggleAiAgent(u.tenantId, id, body.enabled);
    }
    listTemplates() {
        return this.svc.listTemplates();
    }
    createTemplate(body) {
        return this.svc.createTemplate({
            name: body.name,
            category: body.category,
            language: body.language ?? 'es_ES',
            components: body.components,
        });
    }
    deleteTemplate(name) {
        return this.svc.deleteTemplate(name);
    }
    handleIncoming(req) {
        return this.svc.handleIncoming(req.body);
    }
    handleStatus(req) {
        return this.svc.handleStatusUpdate(req.body);
    }
};
exports.WhatsappInboxController = WhatsappInboxController;
__decorate([
    (0, common_1.Get)('conversations'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "listConversations", null);
__decorate([
    (0, common_1.Post)('conversations'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "startConversation", null);
__decorate([
    (0, common_1.Get)('conversations/:id/campaigns'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "conversationCampaigns", null);
__decorate([
    (0, common_1.Put)('conversations/:id/closed'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "conversationClosed", null);
__decorate([
    (0, common_1.Put)('conversations/:id/link-client'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "linkClient", null);
__decorate([
    (0, common_1.Post)('conversations/:id/convert-to-client'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "convertToClient", null);
__decorate([
    (0, common_1.Get)('pipelines'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "pipelines", null);
__decorate([
    (0, common_1.Put)('conversations/:id/contact-data'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", Promise)
], WhatsappInboxController.prototype, "updateContactData", null);
__decorate([
    (0, common_1.Get)('conversations/:id/messages'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "getMessages", null);
__decorate([
    (0, common_1.Post)('conversations/:id/send-text'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "sendText", null);
__decorate([
    (0, common_1.Post)('conversations/:id/send-template'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "sendTemplate", null);
__decorate([
    (0, common_1.Post)('conversations/:id/send-media'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "sendMedia", null);
__decorate([
    (0, common_1.Put)('conversations/:id/call-done'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "callDone", null);
__decorate([
    (0, common_1.Delete)('conversations/:id'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "removeConversation", null);
__decorate([
    (0, common_1.Put)('conversations/:id/ai-agent'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "toggleAiAgent", null);
__decorate([
    (0, common_1.Get)('templates'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "listTemplates", null);
__decorate([
    (0, common_1.Post)('templates'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "createTemplate", null);
__decorate([
    (0, common_1.Delete)('templates/:name'),
    __param(0, (0, common_1.Param)('name')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "deleteTemplate", null);
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)('webhook/incoming'),
    __param(0, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "handleIncoming", null);
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)('webhook/status'),
    __param(0, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], WhatsappInboxController.prototype, "handleStatus", null);
exports.WhatsappInboxController = WhatsappInboxController = __decorate([
    (0, common_1.Controller)('whatsapp-inbox'),
    __metadata("design:paramtypes", [whatsapp_inbox_service_1.WhatsappInboxService, campaigns_service_1.CampaignsService])
], WhatsappInboxController);
//# sourceMappingURL=whatsapp-inbox.controller.js.map