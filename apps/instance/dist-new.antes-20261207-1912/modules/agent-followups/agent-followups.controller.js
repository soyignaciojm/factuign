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
exports.AgentFollowupsController = void 0;
const common_1 = require("@nestjs/common");
const agent_followups_service_1 = require("./agent-followups.service");
let AgentFollowupsController = class AgentFollowupsController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    seedTemplates() { return this.svc.createSeedTemplates(); }
    templatesStatus() { return this.svc.templatesStatus(); }
};
exports.AgentFollowupsController = AgentFollowupsController;
__decorate([
    (0, common_1.Post)('seed-templates'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], AgentFollowupsController.prototype, "seedTemplates", null);
__decorate([
    (0, common_1.Get)('templates-status'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], AgentFollowupsController.prototype, "templatesStatus", null);
exports.AgentFollowupsController = AgentFollowupsController = __decorate([
    (0, common_1.Controller)('agent-followups'),
    __metadata("design:paramtypes", [agent_followups_service_1.AgentFollowupsService])
], AgentFollowupsController);
//# sourceMappingURL=agent-followups.controller.js.map