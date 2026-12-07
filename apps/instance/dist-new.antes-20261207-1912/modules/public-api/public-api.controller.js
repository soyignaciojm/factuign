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
exports.PublicApiController = void 0;
const common_1 = require("@nestjs/common");
const public_decorator_1 = require("../auth/decorators/public.decorator");
const api_key_guard_1 = require("./api-key.guard");
const scopes_decorator_1 = require("./scopes.decorator");
const api_key_context_decorator_1 = require("./api-key-context.decorator");
const clients_service_1 = require("../clients/clients.service");
const whatsapp_inbox_service_1 = require("../whatsapp/whatsapp-inbox.service");
let PublicApiController = class PublicApiController {
    clients;
    whatsapp;
    constructor(clients, whatsapp) {
        this.clients = clients;
        this.whatsapp = whatsapp;
    }
    me(ctx) {
        return { data: { tenant_id: ctx.tenantId, key_id: ctx.keyId, scopes: ctx.scopes } };
    }
    async listContacts(ctx, q) {
        return { data: await this.clients.list(ctx.tenantId, q) };
    }
    async createContact(ctx, body) {
        return { data: await this.clients.create(ctx.tenantId, body) };
    }
    async getContact(ctx, id) {
        return { data: await this.clients.get(ctx.tenantId, id) };
    }
    async updateContact(ctx, id, body) {
        return { data: await this.clients.update(ctx.tenantId, id, body) };
    }
    async listConversations(ctx) {
        return { data: await this.whatsapp.listConversations(ctx.tenantId) };
    }
    async getMessages(ctx, id) {
        return { data: await this.whatsapp.getMessages(ctx.tenantId, id) };
    }
    async sendMessage(ctx, body) {
        const conv = await this.whatsapp.getOrCreateConversation(ctx.tenantId, body.to);
        return { data: await this.whatsapp.sendText(ctx.tenantId, conv.id, body.text) };
    }
};
exports.PublicApiController = PublicApiController;
__decorate([
    (0, common_1.Get)('me'),
    __param(0, (0, api_key_context_decorator_1.CurrentApiKey)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], PublicApiController.prototype, "me", null);
__decorate([
    (0, common_1.Get)('contacts'),
    (0, scopes_decorator_1.Scopes)('contacts:read'),
    __param(0, (0, api_key_context_decorator_1.CurrentApiKey)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], PublicApiController.prototype, "listContacts", null);
__decorate([
    (0, common_1.Post)('contacts'),
    (0, scopes_decorator_1.Scopes)('contacts:write'),
    __param(0, (0, api_key_context_decorator_1.CurrentApiKey)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], PublicApiController.prototype, "createContact", null);
__decorate([
    (0, common_1.Get)('contacts/:id'),
    (0, scopes_decorator_1.Scopes)('contacts:read'),
    __param(0, (0, api_key_context_decorator_1.CurrentApiKey)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], PublicApiController.prototype, "getContact", null);
__decorate([
    (0, common_1.Patch)('contacts/:id'),
    (0, scopes_decorator_1.Scopes)('contacts:write'),
    __param(0, (0, api_key_context_decorator_1.CurrentApiKey)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", Promise)
], PublicApiController.prototype, "updateContact", null);
__decorate([
    (0, common_1.Get)('conversations'),
    (0, scopes_decorator_1.Scopes)('conversations:read'),
    __param(0, (0, api_key_context_decorator_1.CurrentApiKey)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], PublicApiController.prototype, "listConversations", null);
__decorate([
    (0, common_1.Get)('conversations/:id/messages'),
    (0, scopes_decorator_1.Scopes)('messages:read'),
    __param(0, (0, api_key_context_decorator_1.CurrentApiKey)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], PublicApiController.prototype, "getMessages", null);
__decorate([
    (0, common_1.Post)('messages'),
    (0, scopes_decorator_1.Scopes)('messages:send'),
    __param(0, (0, api_key_context_decorator_1.CurrentApiKey)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], PublicApiController.prototype, "sendMessage", null);
exports.PublicApiController = PublicApiController = __decorate([
    (0, common_1.Controller)({ path: 'api/v1', version: common_1.VERSION_NEUTRAL }),
    (0, public_decorator_1.Public)(),
    (0, common_1.UseGuards)(api_key_guard_1.ApiKeyGuard),
    __metadata("design:paramtypes", [clients_service_1.ClientsService,
        whatsapp_inbox_service_1.WhatsappInboxService])
], PublicApiController);
//# sourceMappingURL=public-api.controller.js.map