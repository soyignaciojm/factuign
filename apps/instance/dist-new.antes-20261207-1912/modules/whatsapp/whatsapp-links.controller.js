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
var WhatsappLinksPublicController_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.WhatsappLinksPublicController = exports.WhatsappLinksController = void 0;
const common_1 = require("@nestjs/common");
const public_decorator_1 = require("../auth/decorators/public.decorator");
const roles_decorator_1 = require("../auth/decorators/roles.decorator");
const types_1 = require("../auth/types");
const whatsapp_links_service_1 = require("./whatsapp-links.service");
const fs_1 = require("fs");
const path_1 = require("path");
const PHOTO_FILE = (0, path_1.join)(process.cwd(), 'whatsapp-links-photo.jpg');
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];
const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
let WhatsappLinksController = class WhatsappLinksController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    list() { return { number: this.svc.number, links: this.svc.list() }; }
    create(body) { return this.svc.create(body ?? {}); }
    update(slug, body) { return this.svc.update(slug, body ?? {}); }
    remove(slug) { return this.svc.remove(slug); }
};
exports.WhatsappLinksController = WhatsappLinksController;
__decorate([
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], WhatsappLinksController.prototype, "list", null);
__decorate([
    (0, common_1.Post)(),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], WhatsappLinksController.prototype, "create", null);
__decorate([
    (0, common_1.Put)(':slug'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, common_1.Param)('slug')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], WhatsappLinksController.prototype, "update", null);
__decorate([
    (0, common_1.Delete)(':slug'),
    (0, roles_decorator_1.Roles)(types_1.UserRole.ADMIN),
    __param(0, (0, common_1.Param)('slug')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], WhatsappLinksController.prototype, "remove", null);
exports.WhatsappLinksController = WhatsappLinksController = __decorate([
    (0, common_1.Controller)('whatsapp-links'),
    __metadata("design:paramtypes", [whatsapp_links_service_1.WhatsappLinksService])
], WhatsappLinksController);
let WhatsappLinksPublicController = class WhatsappLinksPublicController {
    static { WhatsappLinksPublicController_1 = this; }
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    static BOT = /bot|crawl|spider|preview|facebookexternalhit|meta-external|whatsapp|slack|telegram|twitter|discord|skype|curl|wget|python|headless|go-http|scan|monitor|lighthouse|pingdom|uptime/i;
    seen = new Map();
    isRealVisit(req, slug, kind) {
        const ua = String(req.headers['user-agent'] ?? '');
        if (!ua || WhatsappLinksPublicController_1.BOT.test(ua))
            return false;
        const ip = String(req.headers['x-real-ip'] ?? req.ip ?? '');
        if (!ip || /^(::ffff:)?127\.|^::1$/.test(ip))
            return false;
        const key = `${kind}:${slug}:${ip}`;
        const now = Date.now();
        if (now - (this.seen.get(key) ?? 0) < 24 * 3600 * 1000)
            return false;
        this.seen.set(key, now);
        if (this.seen.size > 20000)
            for (const [k, t] of this.seen)
                if (now - t > 24 * 3600 * 1000)
                    this.seen.delete(k);
        return true;
    }
    page(title, body, color) {
        return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<meta property="og:title" content="${esc(title)}">
<meta property="og:image" content="/wa/foto.jpg">
<meta property="og:description" content="Escríbeme por WhatsApp y te respondo enseguida.">
<style>
  *{box-sizing:border-box} body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;
  font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f1f5f4;color:#111827}
  .card{width:100%;max-width:440px;background:#fff;border-radius:20px;padding:28px 24px;box-shadow:0 10px 40px rgba(0,0,0,.08)}
  .photo{display:block;width:112px;height:112px;border-radius:50%;object-fit:cover;object-position:center 20%;margin:0 auto 16px;box-shadow:0 4px 16px rgba(0,0,0,.12)}
  h1,.card>p{text-align:center}
  .mark{width:48px;height:48px;border-radius:14px;background:${esc(color)};color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:22px;margin-bottom:14px}
  h1{font-size:22px;line-height:1.25;margin:0 0 6px} p{margin:0 0 16px;color:#4b5563;font-size:15px;line-height:1.5}
  label{display:block;font-size:13px;font-weight:600;color:#374151;margin-bottom:6px}
  textarea{width:100%;min-height:120px;border:1px solid #d1d5db;border-radius:12px;padding:12px;font:inherit;font-size:16px;resize:vertical}
  textarea:focus{outline:2px solid #25D366;border-color:transparent}
  button{width:100%;margin-top:14px;border:0;border-radius:12px;background:#25D366;color:#fff;font:inherit;font-size:17px;font-weight:700;padding:14px;cursor:pointer}
  button:hover{background:#1ebe5b} small{display:block;margin-top:12px;color:#9ca3af;font-size:12px;text-align:center}
</style></head><body><main class="card">${body}</main></body></html>`;
    }
    photo(res) {
        if (!(0, fs_1.existsSync)(PHOTO_FILE)) {
            res.status(404).end();
            return;
        }
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.setHeader('Content-Type', 'image/jpeg');
        res.end((0, fs_1.readFileSync)(PHOTO_FILE));
    }
    async show(slug, req, res) {
        const link = this.svc.find(slug);
        const brand = await this.svc.branding();
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        const head = (0, fs_1.existsSync)(PHOTO_FILE)
            ? `<img class="photo" src="/wa/foto.jpg" alt="" width="112" height="112">`
            : `<div class="mark">${esc((brand.name || 'W').slice(0, 1).toUpperCase())}</div>`;
        if (!link || !this.svc.number) {
            res.status(404).send(this.page('Enlace no disponible', `${head}<h1>Este enlace ya no está disponible</h1><p>Puede que la dirección esté mal escrita o que se haya retirado.</p>`, brand.color));
            return;
        }
        if (this.isRealVisit(req, link.slug, 'views'))
            this.svc.bump(link.slug, 'views');
        const utmFields = UTM_KEYS.map(k => {
            const v = String(req.query?.[k] ?? '').slice(0, 80);
            return v ? `<input type="hidden" name="${k}" value="${esc(v)}">` : '';
        }).join('');
        res.send(this.page('Escríbeme por WhatsApp', `${head}
<h1>Escríbeme por WhatsApp</h1>
<p>Cuéntame qué necesitas. Al pulsar el botón se abre WhatsApp con tu mensaje listo para enviar.</p>
<form method="get" action="/wa/${esc(link.slug)}/go">
  ${utmFields}
  <label for="t">Tu mensaje</label>
  <textarea id="t" name="t" maxlength="600" placeholder="Por ejemplo: quiero información sobre la formación" autofocus></textarea>
  <button type="submit">Abrir WhatsApp</button>
</form>
<small>Se abrirá la aplicación de WhatsApp. Solo tienes que pulsar enviar.</small>`, brand.color));
    }
    go(slug, t, req, res) {
        const link = this.svc.find(slug);
        if (!link || !this.svc.number) {
            res.redirect(302, `/wa/${encodeURIComponent(slug)}`);
            return;
        }
        if (this.isRealVisit(req, link.slug, 'clicks'))
            this.svc.bump(link.slug, 'clicks');
        const written = String(t ?? '').trim().slice(0, 600) || 'Hola';
        const utm = {};
        for (const k of UTM_KEYS) {
            const v = String(req.query?.[k] ?? '').trim().slice(0, 80);
            if (v)
                utm[k] = v;
        }
        this.svc.registerClick(link.slug, written, utm);
        const text = `${written}${this.svc.marker(link)}`;
        res.setHeader('Cache-Control', 'no-store');
        res.redirect(302, `https://wa.me/${this.svc.number}?text=${encodeURIComponent(text)}`);
    }
};
exports.WhatsappLinksPublicController = WhatsappLinksPublicController;
__decorate([
    (0, common_1.Get)('foto.jpg'),
    __param(0, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], WhatsappLinksPublicController.prototype, "photo", null);
__decorate([
    (0, common_1.Get)(':slug'),
    __param(0, (0, common_1.Param)('slug')),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], WhatsappLinksPublicController.prototype, "show", null);
__decorate([
    (0, common_1.Get)(':slug/go'),
    __param(0, (0, common_1.Param)('slug')),
    __param(1, (0, common_1.Query)('t')),
    __param(2, (0, common_1.Req)()),
    __param(3, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object, Object]),
    __metadata("design:returntype", void 0)
], WhatsappLinksPublicController.prototype, "go", null);
exports.WhatsappLinksPublicController = WhatsappLinksPublicController = WhatsappLinksPublicController_1 = __decorate([
    (0, common_1.Controller)({ path: 'wa', version: common_1.VERSION_NEUTRAL }),
    (0, public_decorator_1.Public)(),
    __metadata("design:paramtypes", [whatsapp_links_service_1.WhatsappLinksService])
], WhatsappLinksPublicController);
//# sourceMappingURL=whatsapp-links.controller.js.map