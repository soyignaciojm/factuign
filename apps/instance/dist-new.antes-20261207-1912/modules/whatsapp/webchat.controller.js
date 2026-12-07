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
exports.WebchatPublicController = exports.WebchatAdminController = void 0;
const common_1 = require("@nestjs/common");
const fs_1 = require("fs");
const path_1 = require("path");
const supabase_js_1 = require("@supabase/supabase-js");
const public_decorator_1 = require("../auth/decorators/public.decorator");
const roles_decorator_1 = require("../auth/decorators/roles.decorator");
const types_1 = require("../auth/types");
const supabase_provider_1 = require("../../config/supabase.provider");
const webchat_service_1 = require("./webchat.service");
const webchat_widget_1 = require("./webchat-widget");
const PHOTO_FILE = (0, path_1.join)(process.cwd(), 'whatsapp-links-photo.jpg');
const appUrl = () => (process.env.APP_URL ?? '').replace(/\/$/, '');
let WebchatAdminController = class WebchatAdminController {
    svc;
    sb;
    constructor(svc, sb) {
        this.svc = svc;
        this.sb = sb;
    }
    async get() {
        const { data: tenant } = await this.sb.from('tenants').select('primary_color').limit(1).maybeSingle();
        return { config: this.svc.getConfig(), brand_color: tenant?.primary_color || '#62378e', snippet: `<script src="${appUrl()}/webchat/widget.js" async></script>`, demo: `${appUrl()}/webchat/demo` };
    }
    save(body) { return { config: this.svc.saveConfig(body ?? {}) }; }
};
exports.WebchatAdminController = WebchatAdminController;
__decorate([
    (0, common_1.Get)('settings'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], WebchatAdminController.prototype, "get", null);
__decorate([
    (0, common_1.Put)('settings'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], WebchatAdminController.prototype, "save", null);
exports.WebchatAdminController = WebchatAdminController = __decorate([
    (0, common_1.Controller)('webchat'),
    __param(1, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [webchat_service_1.WebchatService, supabase_js_1.SupabaseClient])
], WebchatAdminController);
let WebchatPublicController = class WebchatPublicController {
    svc;
    sb;
    constructor(svc, sb) {
        this.svc = svc;
        this.sb = sb;
    }
    guard(req, res) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'no-store');
        const from = String(req.headers.origin || req.headers.referer || '');
        if (this.own(req)) {
            if (!this.svc.getConfig().enabled)
                throw new common_1.ForbiddenException('Chat desactivado');
            return;
        }
        if (!this.svc.originAllowed(from))
            throw new common_1.ForbiddenException('El chat no está activado para esta web');
    }
    own(req) {
        const from = String(req.headers.origin || req.headers.referer || '');
        return (!!appUrl() && from.startsWith(appUrl())) || req.headers['sec-fetch-site'] === 'same-origin';
    }
    ip(req) { return String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim(); }
    script(res) {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.end((0, webchat_widget_1.widgetScript)(appUrl()));
    }
    photo(res) {
        if (!(0, fs_1.existsSync)(PHOTO_FILE)) {
            res.status(404).end();
            return;
        }
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.end((0, fs_1.readFileSync)(PHOTO_FILE));
    }
    async config(req, res) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'no-store');
        const cfg = this.svc.getConfig();
        const from = String(req.headers.origin || req.headers.referer || '');
        const own = this.own(req);
        if (!cfg.enabled || !(own || this.svc.originAllowed(from)))
            return { enabled: false };
        const { data: tenant } = await this.sb.from('tenants').select('primary_color').limit(1).maybeSingle();
        return { enabled: true, title: cfg.title, subtitle: cfg.subtitle, welcome: cfg.welcome, placeholder: cfg.placeholder, position: cfg.position, show_active: cfg.show_active, style: cfg.style, color: cfg.color || tenant?.primary_color || '#62378e' };
    }
    session(req, res) {
        this.guard(req, res);
        return this.svc.newSession(this.ip(req));
    }
    message(req, res, body) {
        this.guard(req, res);
        return this.svc.send(String(body?.visitor ?? ''), String(body?.token ?? ''), String(body?.text ?? ''), this.ip(req), String(body?.page ?? ''));
    }
    messages(req, res, visitor, token, after) {
        this.guard(req, res);
        return this.svc.messages(String(visitor ?? ''), String(token ?? ''), after);
    }
    demo(res) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prueba del chat</title>
<style>body{font-family:-apple-system,"Segoe UI",sans-serif;margin:0;min-height:100vh;background:linear-gradient(160deg,#dbeafe 0%,#c7d2fe 45%,#e9d5ff 100%);color:#1f2937}main{max-width:640px;margin:0 auto;padding:60px 20px}h1{font-size:24px;margin:0 0 8px}p{line-height:1.6;color:#4b5563}</style></head>
<body><main><h1>Página de prueba del chat</h1><p>Así se ve el chat en una web. Pulsa el botón redondo de la esquina de abajo y escribe como lo haría un visitante. Contesta el mismo agente que en WhatsApp y la conversación aparece en la bandeja del programa.</p>
<p>Si no ves el botón, el chat está desactivado en Configuración → Chat de la web.</p></main>
<script src="${appUrl()}/webchat/widget.js" async></script></body></html>`);
    }
};
exports.WebchatPublicController = WebchatPublicController;
__decorate([
    (0, common_1.Get)('widget.js'),
    __param(0, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], WebchatPublicController.prototype, "script", null);
__decorate([
    (0, common_1.Get)('foto.jpg'),
    __param(0, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], WebchatPublicController.prototype, "photo", null);
__decorate([
    (0, common_1.Get)('config'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], WebchatPublicController.prototype, "config", null);
__decorate([
    (0, common_1.Post)('session'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], WebchatPublicController.prototype, "session", null);
__decorate([
    (0, common_1.Post)('message'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", void 0)
], WebchatPublicController.prototype, "message", null);
__decorate([
    (0, common_1.Get)('messages'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __param(2, (0, common_1.Query)('visitor')),
    __param(3, (0, common_1.Query)('token')),
    __param(4, (0, common_1.Query)('after')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, String, String, String]),
    __metadata("design:returntype", void 0)
], WebchatPublicController.prototype, "messages", null);
__decorate([
    (0, common_1.Get)('demo'),
    __param(0, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], WebchatPublicController.prototype, "demo", null);
exports.WebchatPublicController = WebchatPublicController = __decorate([
    (0, common_1.Controller)({ path: 'webchat', version: common_1.VERSION_NEUTRAL }),
    (0, public_decorator_1.Public)(),
    __param(1, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [webchat_service_1.WebchatService, supabase_js_1.SupabaseClient])
], WebchatPublicController);
//# sourceMappingURL=webchat.controller.js.map