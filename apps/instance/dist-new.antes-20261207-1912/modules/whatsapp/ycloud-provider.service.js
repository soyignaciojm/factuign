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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var YCloudProviderService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.YCloudProviderService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const axios_1 = __importDefault(require("axios"));
let YCloudProviderService = YCloudProviderService_1 = class YCloudProviderService {
    config;
    logger = new common_1.Logger(YCloudProviderService_1.name);
    BASE = 'https://api.ycloud.com/v2';
    constructor(config) {
        this.config = config;
    }
    headers() {
        const key = process.env.YCLOUD_API_KEY || this.config.get('YCLOUD_API_KEY');
        if (!key)
            throw new common_1.BadRequestException('YCloud no configurado. Añade YCLOUD_API_KEY en Ajustes → Integraciones.');
        return { 'X-API-Key': key, 'Content-Type': 'application/json' };
    }
    get fromNumber() {
        return process.env.YCLOUD_PHONE_NUMBER_ID
            || this.config.get('YCLOUD_PHONE_NUMBER_ID')
            || process.env.YCLOUD_WHATSAPP_NUMBER
            || this.config.get('YCLOUD_WHATSAPP_NUMBER', '');
    }
    async postMessage(payload) {
        if (String(payload.to ?? '').startsWith('web:'))
            return `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        try {
            const res = await axios_1.default.post(`${this.BASE}/whatsapp/messages`, payload, { headers: this.headers() });
            return res.data?.id;
        }
        catch (err) {
            this.logger.error(`YCloud sendMessage error (type=${payload.type}): ${JSON.stringify(err.response?.data ?? err.message)}`);
            throw err;
        }
    }
    async markAsRead(inboundMessageId) {
        await axios_1.default.post(`${this.BASE}/whatsapp/inboundMessages/${inboundMessageId}/markAsRead`, {}, { headers: this.headers() });
    }
    async showTyping(inboundMessageId) {
        await axios_1.default.post(`${this.BASE}/whatsapp/inboundMessages/${inboundMessageId}/typingIndicator`, {}, { headers: this.headers() });
    }
    async sendText(to, text, from = this.fromNumber) {
        return this.postMessage({ from, to, type: 'text', text: { body: text } });
    }
    async sendTemplateWithButtons(to, templateName, params, payloads, language = 'es_ES', from = this.fromNumber) {
        const components = [];
        if (params.length)
            components.push({ type: 'body', parameters: params.map(p => ({ type: 'text', text: p })) });
        payloads.forEach((payload, i) => components.push({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload }] }));
        return this.postMessage({
            from, to, type: 'template',
            template: { name: templateName, language: { code: language, policy: 'deterministic' }, components },
        });
    }
    async sendTemplateFull(to, templateName, opts, from = this.fromNumber) {
        const components = [];
        if (opts.header?.link)
            components.push({ type: 'header', parameters: [{ type: opts.header.type, [opts.header.type]: { link: opts.header.link } }] });
        if (opts.params?.length)
            components.push({ type: 'body', parameters: opts.params.map(p => ({ type: 'text', text: p })) });
        (opts.payloads ?? []).forEach((payload, i) => components.push({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload }] }));
        return this.postMessage({
            from, to, type: 'template',
            template: { name: templateName, language: { code: opts.language ?? 'es_ES', policy: 'deterministic' }, components },
        });
    }
    async sendTemplate(to, templateName, params, language = 'es_ES', from = this.fromNumber) {
        const components = params.length > 0 ? [{
                type: 'body',
                parameters: params.map(p => ({ type: 'text', text: p })),
            }] : [];
        return this.postMessage({
            from, to, type: 'template',
            template: { name: templateName, language: { code: language, policy: 'deterministic' }, components },
        });
    }
    async sendMedia(to, type, mediaUrlOrId, caption, from = this.fromNumber) {
        const isUrl = /^https?:\/\//.test(mediaUrlOrId);
        const mediaPayload = isUrl ? { link: mediaUrlOrId } : { id: mediaUrlOrId };
        if (caption && type !== 'audio')
            mediaPayload.caption = caption;
        if (type === 'audio' && isUrl && /\.(ogg|opus)(\?|$)/i.test(mediaUrlOrId))
            mediaPayload.voice = true;
        return this.postMessage({ from, to, type, [type]: mediaPayload });
    }
    async sendInteractiveButtons(to, params, from = this.fromNumber) {
        return this.postMessage({
            from, to, type: 'interactive',
            interactive: {
                type: 'button',
                ...(params.headerText ? { header: { type: 'text', text: params.headerText } } : {}),
                body: { text: params.bodyText },
                ...(params.footerText ? { footer: { text: params.footerText } } : {}),
                action: { buttons: params.buttons.map(b => ({ type: 'reply', reply: { id: b.id, title: b.title } })) },
            },
        });
    }
    async sendInteractiveList(to, params, from = this.fromNumber) {
        return this.postMessage({
            from, to, type: 'interactive',
            interactive: {
                type: 'list',
                ...(params.headerText ? { header: { type: 'text', text: params.headerText } } : {}),
                body: { text: params.bodyText },
                ...(params.footerText ? { footer: { text: params.footerText } } : {}),
                action: {
                    button: params.buttonLabel,
                    sections: params.sections.map(s => ({
                        title: s.title,
                        rows: s.rows.map(r => ({ id: r.id, title: r.title, description: r.description })),
                    })),
                },
            },
        });
    }
    async downloadMedia(mediaId) {
        const res = await axios_1.default.get(`${this.BASE}/whatsapp/media/${mediaId}`, {
            headers: this.headers(), responseType: 'arraybuffer',
        });
        return {
            buffer: res.data,
            contentType: res.headers['content-type'],
        };
    }
    async listTemplates() {
        const all = [];
        for (let page = 1; page <= 10; page++) {
            const res = await axios_1.default.get(`${this.BASE}/whatsapp/templates`, { headers: this.headers(), params: { page, limit: 100 } });
            const items = res.data?.items ?? [];
            all.push(...items);
            if (items.length < 100)
                break;
        }
        return all;
    }
    async listApprovedTemplates() {
        const items = await this.listTemplates();
        return items.filter(t => t.status === 'APPROVED');
    }
    async createTemplate(dto) {
        const wabaId = process.env.YCLOUD_WABA_ID || this.config.get('YCLOUD_WABA_ID', '');
        const res = await axios_1.default.post(`${this.BASE}/whatsapp/templates`, {
            wabaId, name: dto.name, category: dto.category,
            language: dto.language ?? 'es_ES', components: dto.components,
        }, { headers: this.headers() });
        return res.data;
    }
    async deleteTemplate(name) {
        const wabaId = process.env.YCLOUD_WABA_ID || this.config.get('YCLOUD_WABA_ID', '');
        await axios_1.default.delete(`${this.BASE}/whatsapp/templates/${wabaId}/${name}`, { headers: this.headers() });
        return { ok: true };
    }
};
exports.YCloudProviderService = YCloudProviderService;
exports.YCloudProviderService = YCloudProviderService = YCloudProviderService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [config_1.ConfigService])
], YCloudProviderService);
//# sourceMappingURL=ycloud-provider.service.js.map