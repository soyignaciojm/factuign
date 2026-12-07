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
exports.CampaignsHookController = exports.CampaignsController = void 0;
const common_1 = require("@nestjs/common");
const campaigns_service_1 = require("./campaigns.service");
const current_user_decorator_1 = require("../auth/decorators/current-user.decorator");
const roles_decorator_1 = require("../auth/decorators/roles.decorator");
const public_decorator_1 = require("../auth/decorators/public.decorator");
const types_1 = require("../auth/types");
let CampaignsController = class CampaignsController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    list(u) { return this.svc.list(u.tenantId); }
    create(u, dto) { return this.svc.create(u.tenantId, dto ?? {}); }
    update(u, id, dto) { return this.svc.update(u.tenantId, id, dto ?? {}); }
    remove(u, id) { return this.svc.remove(u.tenantId, id); }
    contacts(u, id) { return this.svc.contacts(u.tenantId, id); }
    add(u, id, dto) { return this.svc.enrollManual(u.tenantId, id, dto ?? {}); }
    stop(u, cid) { return this.svc.stopContact(u.tenantId, cid); }
    convert(u, cid, dto) { return this.svc.setConverted(u.tenantId, cid, true, dto?.value); }
    unconvert(u, cid) { return this.svc.setConverted(u.tenantId, cid, false); }
    analyze(u, id) { return this.svc.analyze(u.tenantId, id); }
    async media(u, req, name = 'archivo', type = '') {
        const chunks = [];
        let size = 0;
        for await (const c of req) {
            size += c.length;
            if (size > 17 * 1024 * 1024)
                throw new common_1.BadRequestException('El archivo pesa más de 16 MB.');
            chunks.push(c);
        }
        return this.svc.uploadMedia(u.tenantId, String(name).slice(0, 120), String(type || req.headers['content-type'] || ''), Buffer.concat(chunks));
    }
};
exports.CampaignsController = CampaignsController;
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], CampaignsController.prototype, "list", null);
__decorate([
    (0, common_1.Post)(),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], CampaignsController.prototype, "create", null);
__decorate([
    (0, common_1.Put)(':id'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], CampaignsController.prototype, "update", null);
__decorate([
    (0, common_1.Delete)(':id'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], CampaignsController.prototype, "remove", null);
__decorate([
    (0, common_1.Get)(':id/contacts'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], CampaignsController.prototype, "contacts", null);
__decorate([
    (0, common_1.Post)(':id/contacts'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], CampaignsController.prototype, "add", null);
__decorate([
    (0, common_1.Put)('contacts/:contactId/stop'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('contactId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], CampaignsController.prototype, "stop", null);
__decorate([
    (0, common_1.Put)('contacts/:contactId/convert'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('contactId')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], CampaignsController.prototype, "convert", null);
__decorate([
    (0, common_1.Put)('contacts/:contactId/unconvert'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('contactId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], CampaignsController.prototype, "unconvert", null);
__decorate([
    (0, common_1.Post)(':id/analyze'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    (0, common_1.HttpCode)(200),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], CampaignsController.prototype, "analyze", null);
__decorate([
    (0, common_1.Post)('media'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Query)('name')),
    __param(3, (0, common_1.Query)('type')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object, Object]),
    __metadata("design:returntype", Promise)
], CampaignsController.prototype, "media", null);
exports.CampaignsController = CampaignsController = __decorate([
    (0, common_1.Controller)('campaigns'),
    __metadata("design:paramtypes", [campaigns_service_1.CampaignsService])
], CampaignsController);
let CampaignsHookController = class CampaignsHookController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    hook(key, body) {
        if (!/^[a-f0-9]{20,64}$/.test(key))
            return { ok: false };
        return this.svc.enrollByHook(key, body ?? {});
    }
    stop(key, body) {
        if (!/^[a-f0-9]{20,64}$/.test(key))
            return { ok: false };
        return this.svc.stopByHook(key, body ?? {});
    }
    conversion(key, body) {
        if (!/^[a-f0-9]{20,64}$/.test(key))
            return { ok: false, reason: 'unknown' };
        return this.svc.convertByHook(key, body ?? {});
    }
};
exports.CampaignsHookController = CampaignsHookController;
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)(':key'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Param)('key')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], CampaignsHookController.prototype, "hook", null);
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)(':key/stop'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Param)('key')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], CampaignsHookController.prototype, "stop", null);
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)(':key/conversion'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Param)('key')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], CampaignsHookController.prototype, "conversion", null);
exports.CampaignsHookController = CampaignsHookController = __decorate([
    (0, common_1.Controller)({ path: 'webhooks/campaign', version: common_1.VERSION_NEUTRAL }),
    __metadata("design:paramtypes", [campaigns_service_1.CampaignsService])
], CampaignsHookController);
//# sourceMappingURL=campaigns.controller.js.map