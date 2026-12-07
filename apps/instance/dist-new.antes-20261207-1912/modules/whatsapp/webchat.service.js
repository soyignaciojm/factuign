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
var WebchatService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.WebchatService = exports.isWebConversation = exports.WEB_PREFIX = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const crypto_1 = require("crypto");
const fs_1 = require("fs");
const path_1 = require("path");
const whatsapp_inbox_service_1 = require("./whatsapp-inbox.service");
const FILE = (0, path_1.join)(process.cwd(), 'webchat.json');
const DEFAULTS = {
    enabled: false,
    title: 'Ignacio Jiménez',
    subtitle: '',
    welcome: 'Hola 👋 ¿En qué te puedo ayudar?',
    placeholder: 'Escribe tu mensaje…',
    position: 'right',
    show_active: true,
    color: '',
    style: 'solid',
    allowed_origins: [],
};
exports.WEB_PREFIX = 'web:';
const isWebConversation = (phone) => String(phone ?? '').startsWith(exports.WEB_PREFIX);
exports.isWebConversation = isWebConversation;
let WebchatService = WebchatService_1 = class WebchatService {
    config;
    inbox;
    logger = new common_1.Logger(WebchatService_1.name);
    hits = new Map();
    constructor(config, inbox) {
        this.config = config;
        this.inbox = inbox;
    }
    getConfig() {
        try {
            if ((0, fs_1.existsSync)(FILE))
                return { ...DEFAULTS, ...JSON.parse((0, fs_1.readFileSync)(FILE, 'utf8')) };
        }
        catch (e) {
            this.logger.warn(`webchat.json ilegible: ${e.message}`);
        }
        return { ...DEFAULTS };
    }
    saveConfig(body) {
        const cur = this.getConfig();
        const txt = (v, max, fallback) => (typeof v === 'string' ? v.trim().slice(0, max) : fallback);
        const origins = Array.isArray(body.allowed_origins) ? body.allowed_origins : cur.allowed_origins;
        const next = {
            enabled: typeof body.enabled === 'boolean' ? body.enabled : cur.enabled,
            title: txt(body.title, 60, cur.title) || DEFAULTS.title,
            subtitle: txt(body.subtitle, 80, cur.subtitle),
            welcome: txt(body.welcome, 300, cur.welcome),
            placeholder: txt(body.placeholder, 60, cur.placeholder) || DEFAULTS.placeholder,
            position: body.position === 'left' || body.position === 'right' ? body.position : cur.position,
            show_active: typeof body.show_active === 'boolean' ? body.show_active : cur.show_active,
            color: typeof body.color === 'string' ? (/^#[0-9a-f]{6}$/i.test(body.color.trim()) ? body.color.trim().toLowerCase() : '') : cur.color,
            style: body.style === 'glass' || body.style === 'solid' ? body.style : cur.style,
            allowed_origins: [...new Set(origins.map(o => String(o ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(o => /^[a-z0-9.-]+(:\d+)?$/.test(o)))].slice(0, 20),
        };
        (0, fs_1.writeFileSync)(FILE, JSON.stringify(next, null, 2));
        return next;
    }
    originAllowed(origin) {
        const cfg = this.getConfig();
        if (!cfg.enabled)
            return false;
        if (!cfg.allowed_origins.length)
            return true;
        const host = String(origin ?? '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
        if (!host)
            return false;
        return cfg.allowed_origins.some(o => host === o || host.endsWith(`.${o}`) || host.replace(/^www\./, '') === o.replace(/^www\./, ''));
    }
    secret() {
        return process.env.SUPABASE_SERVICE_KEY || this.config.get('SUPABASE_SERVICE_KEY') || 'webchat';
    }
    sign(visitor) {
        return (0, crypto_1.createHmac)('sha256', this.secret()).update(`webchat:${visitor}`).digest('hex').slice(0, 32);
    }
    check(visitor, token) {
        if (!/^[a-f0-9]{24}$/.test(visitor ?? '') || this.sign(visitor) !== token)
            throw new common_1.ForbiddenException('Sesión no válida');
    }
    limit(key, max, windowMs) {
        const now = Date.now();
        const list = (this.hits.get(key) ?? []).filter(t => now - t < windowMs);
        if (list.length >= max)
            throw new common_1.BadRequestException('Has enviado muchos mensajes seguidos. Espera un momento y vuelve a intentarlo.');
        list.push(now);
        this.hits.set(key, list);
        if (this.hits.size > 5000)
            for (const [k, v] of this.hits)
                if (!v.some(t => now - t < 3600000))
                    this.hits.delete(k);
    }
    newSession(ip) {
        this.limit(`s:${ip}`, 20, 3600000);
        const visitor = (0, crypto_1.randomBytes)(12).toString('hex');
        return { visitor, token: this.sign(visitor) };
    }
    async send(visitor, token, text, ip, page) {
        this.check(visitor, token);
        const clean = String(text ?? '').replace(/\s+\n/g, '\n').trim().slice(0, 1500);
        if (!clean)
            throw new common_1.BadRequestException('Mensaje vacío');
        this.limit(`m:${visitor}`, 20, 10 * 60000);
        this.limit(`i:${ip}`, 60, 10 * 60000);
        await this.inbox.handleWebIncoming(`${exports.WEB_PREFIX}${visitor}`, clean, { page: String(page ?? '').slice(0, 300) });
        return { ok: true };
    }
    async messages(visitor, token, after) {
        this.check(visitor, token);
        return this.inbox.webMessages(`${exports.WEB_PREFIX}${visitor}`, after);
    }
};
exports.WebchatService = WebchatService;
exports.WebchatService = WebchatService = WebchatService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)((0, common_1.forwardRef)(() => whatsapp_inbox_service_1.WhatsappInboxService))),
    __metadata("design:paramtypes", [config_1.ConfigService,
        whatsapp_inbox_service_1.WhatsappInboxService])
], WebchatService);
//# sourceMappingURL=webchat.service.js.map