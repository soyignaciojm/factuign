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
exports.EmailInboxModule = exports.EmailInboxController = void 0;
const common_1 = require("@nestjs/common");
const common_2 = require("@nestjs/common");
const email_inbox_service_1 = require("./email-inbox.service");
const supabase_provider_1 = require("../../config/supabase.provider");
const admin_config_module_1 = require("../admin-config/admin-config.module");
const clients_module_1 = require("../clients/clients.module");
const admin_config_service_1 = require("../admin-config/admin-config.service");
const current_user_decorator_1 = require("../auth/decorators/current-user.decorator");
const roles_decorator_1 = require("../auth/decorators/roles.decorator");
const types_1 = require("../auth/types");
let EmailInboxController = class EmailInboxController {
    svc;
    admin;
    constructor(svc, admin) {
        this.svc = svc;
        this.admin = admin;
    }
    status() { return this.svc.status(); }
    async save(body) {
        const vars = {};
        if (typeof body?.host === 'string')
            vars.IMAP_HOST = body.host.trim();
        if (body?.port)
            vars.IMAP_PORT = String(Number(body.port) || 993);
        if (typeof body?.user === 'string')
            vars.IMAP_USER = body.user.trim();
        if (body?.pass)
            vars.IMAP_PASS = String(body.pass);
        if (typeof body?.enabled === 'boolean')
            vars.IMAP_SYNC = body.enabled ? 'on' : 'off';
        await this.admin.updateEnvVars(vars);
        return this.svc.status();
    }
    test(body) { return this.svc.test(body ?? {}); }
    sync(body) { return this.svc.sync(typeof body?.client_id === 'string' ? body.client_id : undefined); }
    mailbox(u, folder, limit) {
        return this.svc.mailbox(u.tenantId, folder === 'sent' ? 'sent' : 'inbox', Number(limit) || 50);
    }
    message(folder, uid) {
        return this.svc.message(folder === 'sent' ? 'sent' : 'inbox', Number(uid) || 0);
    }
    draft(u, body) { return this.svc.buildDraft(u.tenantId, Number(body?.uid) || 0, !!body?.force); }
    saveDraft(body) { return this.svc.saveDraft(String(body?.key ?? ''), String(body?.text ?? '')); }
    reply(body) { return this.svc.sendDraft(Number(body?.uid) || 0, String(body?.text ?? '')); }
    remove(folder, uid) {
        return this.svc.deleteMessage(folder === 'sent' ? 'sent' : 'inbox', Number(uid) || 0);
    }
    removeClientEmail(u, id) { return this.svc.deleteClientEmail(u.tenantId, id); }
    forClient(u, id) { return this.svc.forClient(u.tenantId, id); }
};
exports.EmailInboxController = EmailInboxController;
__decorate([
    (0, common_2.Get)('status'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], EmailInboxController.prototype, "status", null);
__decorate([
    (0, common_2.Put)('config'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, common_2.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], EmailInboxController.prototype, "save", null);
__decorate([
    (0, common_2.Post)('test'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, common_2.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], EmailInboxController.prototype, "test", null);
__decorate([
    (0, common_2.Post)('sync'),
    __param(0, (0, common_2.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], EmailInboxController.prototype, "sync", null);
__decorate([
    (0, common_2.Get)('mailbox'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_2.Query)('folder')),
    __param(2, (0, common_2.Query)('limit')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String]),
    __metadata("design:returntype", void 0)
], EmailInboxController.prototype, "mailbox", null);
__decorate([
    (0, common_2.Get)('message'),
    __param(0, (0, common_2.Query)('folder')),
    __param(1, (0, common_2.Query)('uid')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], EmailInboxController.prototype, "message", null);
__decorate([
    (0, common_2.Post)('draft'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_2.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], EmailInboxController.prototype, "draft", null);
__decorate([
    (0, common_2.Put)('draft'),
    __param(0, (0, common_2.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], EmailInboxController.prototype, "saveDraft", null);
__decorate([
    (0, common_2.Post)('reply'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, common_2.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], EmailInboxController.prototype, "reply", null);
__decorate([
    (0, common_2.Delete)('message'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, common_2.Query)('folder')),
    __param(1, (0, common_2.Query)('uid')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], EmailInboxController.prototype, "remove", null);
__decorate([
    (0, common_2.Delete)('client-email/:id'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_2.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], EmailInboxController.prototype, "removeClientEmail", null);
__decorate([
    (0, common_2.Get)('client/:id'),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_2.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], EmailInboxController.prototype, "forClient", null);
exports.EmailInboxController = EmailInboxController = __decorate([
    (0, common_2.Controller)('email-inbox'),
    __metadata("design:paramtypes", [email_inbox_service_1.EmailInboxService, admin_config_service_1.AdminConfigService])
], EmailInboxController);
let EmailInboxModule = class EmailInboxModule {
};
exports.EmailInboxModule = EmailInboxModule;
exports.EmailInboxModule = EmailInboxModule = __decorate([
    (0, common_1.Module)({
        imports: [admin_config_module_1.AdminConfigModule, clients_module_1.ClientsModule],
        controllers: [EmailInboxController],
        providers: [email_inbox_service_1.EmailInboxService, supabase_provider_1.SupabaseAdminProvider],
        exports: [email_inbox_service_1.EmailInboxService],
    })
], EmailInboxModule);
//# sourceMappingURL=email-inbox.module.js.map