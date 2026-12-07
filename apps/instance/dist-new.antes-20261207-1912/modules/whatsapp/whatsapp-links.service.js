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
var WhatsappLinksService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.WhatsappLinksService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const supabase_js_1 = require("@supabase/supabase-js");
const fs_1 = require("fs");
const path_1 = require("path");
const supabase_provider_1 = require("../../config/supabase.provider");
const DEFAULTS = [
    { slug: 'linkedin', label: 'LinkedIn', message: 'Hola, te escribo desde LinkedIn.' },
    { slug: 'instagram', label: 'Instagram', message: 'Hola, te escribo desde Instagram.' },
    { slug: 'youtube', label: 'YouTube', message: 'Hola, te escribo desde YouTube.' },
];
let WhatsappLinksService = class WhatsappLinksService {
    static { WhatsappLinksService_1 = this; }
    config;
    sb;
    logger = new common_1.Logger(WhatsappLinksService_1.name);
    file = (0, path_1.join)(process.cwd(), 'whatsapp-links.json');
    constructor(config, sb) {
        this.config = config;
        this.sb = sb;
    }
    read() {
        if (!(0, fs_1.existsSync)(this.file)) {
            const now = new Date().toISOString();
            const seeded = DEFAULTS.map(d => ({ ...d, clicks: 0, views: 0, created_at: now }));
            this.write(seeded);
            return seeded;
        }
        try {
            return JSON.parse((0, fs_1.readFileSync)(this.file, 'utf8'));
        }
        catch (e) {
            this.logger.error(`whatsapp-links.json ilegible: ${e.message}`);
            return [];
        }
    }
    write(links) { (0, fs_1.writeFileSync)(this.file, JSON.stringify(links, null, 2)); }
    static M_EDGE = '\u2063';
    static M_ZERO = '\u200B';
    static M_ONE = '\u200C';
    static MARK_RE = /\u2063([\u200B\u200C]{10})\u2063/;
    pending = [];
    withCodes(links) {
        let max = links.reduce((m, l) => Math.max(m, l.code ?? 0), 0);
        let changed = false;
        for (const l of links)
            if (!l.code) {
                l.code = ++max;
                changed = true;
            }
        if (changed)
            this.write(links);
        return links;
    }
    marker(link) {
        const code = (this.withCodes(this.read()).find(l => l.slug === link.slug)?.code ?? 0) & 1023;
        const bits = code.toString(2).padStart(10, '0').split('').map(b => (b === '1' ? WhatsappLinksService_1.M_ONE : WhatsappLinksService_1.M_ZERO)).join('');
        return `${WhatsappLinksService_1.M_EDGE}${bits}${WhatsappLinksService_1.M_EDGE}`;
    }
    static clean(text) {
        return String(text ?? '').replace(/[\u200B\u200C\u2063]/g, '').trim();
    }
    registerClick(slug, text, utm) {
        const now = Date.now();
        while (this.pending.length && now - this.pending[0].at > 2 * 3600 * 1000)
            this.pending.shift();
        this.pending.push({ slug, text: WhatsappLinksService_1.norm(text), at: now, utm });
        if (this.pending.length > 500)
            this.pending.shift();
    }
    resolveOrigin(rawText, isNewConversation) {
        const origin = this.matchOrigin(rawText, isNewConversation);
        if (origin) {
            const links = this.read();
            const link = links.find(l => l.slug === origin.slug);
            if (link) {
                link.wrote = (link.wrote ?? 0) + 1;
                this.write(links);
            }
        }
        return origin;
    }
    matchOrigin(rawText, isNewConversation) {
        const links = this.withCodes(this.read());
        const now = Date.now();
        const take = (i, via) => {
            const click = this.pending.splice(i, 1)[0];
            const link = links.find(l => l.slug === click.slug);
            return link ? { slug: link.slug, label: link.label, ...click.utm, via } : undefined;
        };
        const m = WhatsappLinksService_1.MARK_RE.exec(String(rawText ?? ''));
        if (m) {
            const code = parseInt(m[1].split('').map(c => (c === WhatsappLinksService_1.M_ONE ? '1' : '0')).join(''), 2);
            const link = links.find(l => l.code === code);
            if (link) {
                const i = this.pending.findIndex(p => p.slug === link.slug && now - p.at < 2 * 3600 * 1000);
                const utm = i >= 0 ? this.pending.splice(i, 1)[0].utm : {};
                return { slug: link.slug, label: link.label, ...utm, via: 'marker' };
            }
        }
        const n = WhatsappLinksService_1.norm(WhatsappLinksService_1.clean(rawText));
        if (n) {
            const i = this.pending.findIndex(p => p.text && p.text === n && now - p.at < 3600 * 1000);
            if (i >= 0)
                return take(i, 'click');
        }
        if (isNewConversation) {
            const recent = this.pending.map((p, i) => ({ p, i })).filter(x => now - x.p.at < 10 * 60000);
            if (recent.length === 1)
                return take(recent[0].i, 'click');
        }
        const legacy = this.detect(rawText);
        return legacy ? { slug: legacy.slug, label: legacy.label, via: 'text' } : undefined;
    }
    static norm(v) {
        return String(v ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    }
    slugify(v) {
        return WhatsappLinksService_1.norm(v).replace(/ /g, '-').slice(0, 40);
    }
    get number() {
        return (process.env.YCLOUD_PHONE_NUMBER_ID || this.config.get('YCLOUD_PHONE_NUMBER_ID') || '').replace(/\D/g, '');
    }
    baseUrl() {
        return (process.env.APP_URL || this.config.get('APP_URL') || '').replace(/\/$/, '');
    }
    list() {
        return this.read().map(l => ({ ...l, wrote: l.wrote ?? 0, not_wrote: Math.max(0, (l.clicks ?? 0) - (l.wrote ?? 0)), url: `${this.baseUrl()}/wa/${l.slug}` }));
    }
    find(slug) {
        return this.read().find(l => l.slug === String(slug ?? '').toLowerCase());
    }
    create(dto) {
        const label = String(dto.label ?? '').trim().slice(0, 40);
        if (!label)
            throw new common_1.BadRequestException('Pon un nombre para el origen (por ejemplo «TikTok»).');
        const slug = this.slugify(dto.slug || label);
        if (!slug)
            throw new common_1.BadRequestException('El nombre no sirve para formar una dirección.');
        const links = this.read();
        if (links.some(l => l.slug === slug))
            throw new common_1.BadRequestException(`Ya existe un enlace «${slug}».`);
        const message = String(dto.message ?? '').trim().slice(0, 200) || `Hola, te escribo desde ${label}.`;
        this.assertUniqueMessage(links, message);
        links.push({ slug, label, message, clicks: 0, views: 0, created_at: new Date().toISOString(), code: links.reduce((m, l) => Math.max(m, l.code ?? 0), 0) + 1 });
        this.write(links);
        return this.list().find(l => l.slug === slug);
    }
    update(slug, dto) {
        const links = this.read();
        const link = links.find(l => l.slug === slug);
        if (!link)
            throw new common_1.NotFoundException('Enlace no encontrado');
        if (dto.label !== undefined) {
            const label = String(dto.label).trim().slice(0, 40);
            if (!label)
                throw new common_1.BadRequestException('El nombre no puede quedar vacío.');
            link.label = label;
        }
        if (dto.message !== undefined) {
            const message = String(dto.message).trim().slice(0, 200);
            if (!message)
                throw new common_1.BadRequestException('El mensaje no puede quedar vacío: es lo que identifica el origen.');
            this.assertUniqueMessage(links.filter(l => l.slug !== slug), message);
            link.message = message;
        }
        this.write(links);
        return this.list().find(l => l.slug === slug);
    }
    remove(slug) {
        const links = this.read();
        if (!links.some(l => l.slug === slug))
            throw new common_1.NotFoundException('Enlace no encontrado');
        this.write(links.filter(l => l.slug !== slug));
        return { ok: true };
    }
    assertUniqueMessage(others, message) {
        const n = WhatsappLinksService_1.norm(message);
        if (others.some(l => { const o = WhatsappLinksService_1.norm(l.message); return o.includes(n) || n.includes(o); })) {
            throw new common_1.BadRequestException('Otro enlace usa un mensaje igual o contenido en este: no se podría saber de cuál viene.');
        }
    }
    bump(slug, field) {
        try {
            const links = this.read();
            const link = links.find(l => l.slug === slug);
            if (!link)
                return;
            link[field] = (link[field] ?? 0) + 1;
            this.write(links);
        }
        catch (e) {
            this.logger.warn(`no se pudo contar ${field}: ${e.message}`);
        }
    }
    detect(text) {
        const n = WhatsappLinksService_1.norm(text);
        if (!n)
            return undefined;
        return this.read()
            .filter(l => n.includes(WhatsappLinksService_1.norm(l.message)))
            .sort((a, b) => b.message.length - a.message.length)[0];
    }
    async originOfConversation(conversationId) {
        const { data: conv } = await this.sb.from('whatsapp_conversations').select('contact_data').eq('id', conversationId).maybeSingle();
        const saved = conv?.contact_data?.origin;
        if (saved?.label)
            return { slug: saved.slug, label: saved.label };
        const { data } = await this.sb.from('whatsapp_messages').select('content')
            .eq('conversation_id', conversationId).eq('direction', 'inbound')
            .order('created_at', { ascending: true }).limit(30);
        for (const m of data ?? []) {
            const hit = this.detect(m.content ?? '');
            if (hit)
                return hit;
        }
        return undefined;
    }
    async branding() {
        const { data } = await this.sb.from('tenants').select('name, logo_url, primary_color').limit(1).maybeSingle();
        return { name: data?.name ?? '', logo: data?.logo_url ?? null, color: data?.primary_color ?? '#25D366' };
    }
};
exports.WhatsappLinksService = WhatsappLinksService;
exports.WhatsappLinksService = WhatsappLinksService = WhatsappLinksService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [config_1.ConfigService,
        supabase_js_1.SupabaseClient])
], WhatsappLinksService);
//# sourceMappingURL=whatsapp-links.service.js.map