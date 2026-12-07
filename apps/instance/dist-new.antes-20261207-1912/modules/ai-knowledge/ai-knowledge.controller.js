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
exports.AiKnowledgeController = void 0;
const common_1 = require("@nestjs/common");
const ai_knowledge_service_1 = require("./ai-knowledge.service");
const current_user_decorator_1 = require("../auth/decorators/current-user.decorator");
let AiKnowledgeController = class AiKnowledgeController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    list(u) { return this.svc.list(u.tenantId); }
    get(u, id) { return this.svc.get(u.tenantId, id); }
    create(u, body) {
        return this.svc.create(u.tenantId, body.title, body.content);
    }
    update(u, id, body) {
        return this.svc.update(u.tenantId, id, body);
    }
    remove(u, id) { return this.svc.remove(u.tenantId, id); }
    reindex(u) { return this.svc.reindexAll(u.tenantId); }
    getAgentSettings(u) { return this.svc.getAgentSettings(u.tenantId); }
    updateAgentSettings(u, body) {
        return this.svc.updateAgentSettings(u.tenantId, body);
    }
};
exports.AiKnowledgeController = AiKnowledgeController;
__decorate([
    (0, common_1.Get)('documents'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AiKnowledgeController.prototype, "list", null);
__decorate([
    (0, common_1.Get)('documents/:id'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], AiKnowledgeController.prototype, "get", null);
__decorate([
    (0, common_1.Post)('documents'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], AiKnowledgeController.prototype, "create", null);
__decorate([
    (0, common_1.Patch)('documents/:id'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], AiKnowledgeController.prototype, "update", null);
__decorate([
    (0, common_1.Delete)('documents/:id'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], AiKnowledgeController.prototype, "remove", null);
__decorate([
    (0, common_1.Post)('reindex'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AiKnowledgeController.prototype, "reindex", null);
__decorate([
    (0, common_1.Get)('agent-settings'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AiKnowledgeController.prototype, "getAgentSettings", null);
__decorate([
    (0, common_1.Patch)('agent-settings'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], AiKnowledgeController.prototype, "updateAgentSettings", null);
exports.AiKnowledgeController = AiKnowledgeController = __decorate([
    (0, common_1.Controller)('ai-knowledge'),
    __metadata("design:paramtypes", [ai_knowledge_service_1.AiKnowledgeService])
], AiKnowledgeController);
//# sourceMappingURL=ai-knowledge.controller.js.map