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
var SystemeMcpService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.SystemeMcpService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const axios_1 = __importDefault(require("axios"));
let SystemeMcpService = SystemeMcpService_1 = class SystemeMcpService {
    config;
    logger = new common_1.Logger(SystemeMcpService_1.name);
    ENDPOINT = 'https://mcp.systeme.io/mcp';
    constructor(config) {
        this.config = config;
    }
    key(override) {
        return override || process.env.SYSTEME_IO_MCP_KEY || this.config.get('SYSTEME_IO_MCP_KEY') || '';
    }
    get configured() { return !!this.key(); }
    get leadTag() {
        return (process.env.SYSTEME_IO_LEAD_TAG ?? this.config.get('SYSTEME_IO_LEAD_TAG') ?? '').trim();
    }
    parse(body) {
        if (body && typeof body === 'object')
            return body;
        const text = String(body ?? '');
        const lines = text.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).filter(Boolean);
        for (const l of lines.reverse()) {
            try {
                const j = JSON.parse(l);
                if (j && (j.result !== undefined || j.error !== undefined))
                    return j;
            }
            catch { }
        }
        try {
            return JSON.parse(text);
        }
        catch {
            return null;
        }
    }
    async rpc(key, method, params, sessionId, notification = false) {
        const res = await axios_1.default.post(this.ENDPOINT, notification ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: Date.now(), method, params }, {
            params: { mcpKey: key },
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json, text/event-stream',
                ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
            },
            timeout: 20000,
            responseType: 'text',
            transformResponse: [d => d],
            validateStatus: s => s < 500,
        });
        if (res.status === 401 || res.status === 403)
            throw new Error('Systeme.io ha rechazado la MCP key (caducada o incorrecta)');
        if (res.status >= 400)
            throw new Error(`Systeme.io MCP respondió ${res.status}`);
        if (notification)
            return { session: sessionId, data: null };
        const data = this.parse(res.data);
        if (data?.error)
            throw new Error(data.error.message ?? 'Error del servidor MCP de Systeme.io');
        return { session: res.headers['mcp-session-id'] ?? sessionId, data: data?.result };
    }
    async open(key) {
        const init = await this.rpc(key, 'initialize', {
            protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'factuign', version: '1.0' },
        });
        await this.rpc(key, 'notifications/initialized', {}, init.session, true).catch(() => undefined);
        return init.session;
    }
    async tool(key, session, name, args) {
        const { data } = await this.rpc(key, 'tools/call', { name, arguments: args }, session);
        const text = (data?.content ?? []).filter((c) => c?.type === 'text').map((c) => c.text).join('\n');
        if (data?.isError)
            throw new Error(text.slice(0, 300) || `La herramienta ${name} ha fallado`);
        if (data?.structuredContent)
            return data.structuredContent;
        try {
            return JSON.parse(text);
        }
        catch {
            return text;
        }
    }
    items(result) {
        if (Array.isArray(result))
            return result;
        return result?.items ?? result?.data ?? result?.results ?? [];
    }
    async test(keyOverride) {
        const key = this.key(keyOverride);
        if (!key)
            return { ok: false, error: 'No hay MCP key configurada. Guárdala primero.' };
        try {
            const session = await this.open(key);
            const { data } = await this.rpc(key, 'tools/list', {}, session);
            return { ok: true, tools: (data?.tools ?? []).length };
        }
        catch (e) {
            return { ok: false, error: e.message };
        }
    }
    async pushContact(c) {
        const key = this.key();
        if (!key)
            return { ok: false, error: 'sin MCP key' };
        if (!c.email)
            return { ok: false, error: 'sin email' };
        try {
            const session = await this.open(key);
            const found = this.items(await this.tool(key, session, 'get_contacts', { data: { email: c.email, limit: 10 } }));
            let contactId = found[0]?.id;
            const created = !contactId;
            if (!contactId) {
                const [first, ...rest] = (c.name ?? '').trim().split(/\s+/);
                const fields = [
                    first ? { slug: 'first_name', value: first } : null,
                    rest.length ? { slug: 'surname', value: rest.join(' ') } : null,
                    c.phone ? { slug: 'phone_number', value: c.phone } : null,
                ].filter(Boolean);
                const res = await this.tool(key, session, 'create_contact', { data: { email: c.email, locale: 'es', fields } });
                contactId = res?.id ?? res?.contact?.id;
            }
            if (!contactId)
                return { ok: false, error: 'Systeme.io no devolvió el id del contacto' };
            const wanted = [...new Set([c.noLeadTag ? '' : this.leadTag, ...(c.tags ?? [])].map(t => (t ?? '').trim()).filter(Boolean))];
            const missingTags = [];
            for (const tagName of wanted) {
                try {
                    const tags = this.items(await this.tool(key, session, 'get_tags', { data: { query: tagName, limit: 100 } }));
                    let tagId = tags.find((t) => String(t.name).toLowerCase() === tagName.toLowerCase())?.id;
                    if (!tagId) {
                        const t = await this.tool(key, session, 'create_tag', { data: { name: tagName.slice(0, 64) } });
                        tagId = t?.id ?? t?.tag?.id;
                    }
                    if (!tagId)
                        throw new Error('sin id de etiqueta');
                    await this.tool(key, session, 'assign_contact_tag', { contactId, tagId });
                }
                catch (e) {
                    if (!/already|ya /i.test(e.message))
                        missingTags.push(tagName);
                    this.logger.warn(`Systeme.io: etiqueta «${tagName}» no asignada (${e.message})`);
                }
            }
            this.logger.log(`Systeme.io MCP: contacto ${created ? 'creado' : 'ya existente'} #${contactId}`);
            return { ok: true, contactId, created, missingTags };
        }
        catch (e) {
            this.logger.error(`Systeme.io MCP: ${e.message}`);
            return { ok: false, error: e.message };
        }
    }
    async listCourses() {
        const key = this.key();
        if (!key)
            throw new Error('No hay MCP key de Systeme.io configurada (Ajustes → Integraciones).');
        const session = await this.open(key);
        const out = [];
        let startingAfter;
        for (let page = 0; page < 10; page++) {
            const res = await this.tool(key, session, 'get_courses', { data: { limit: 100, order: 'desc', ...(startingAfter ? { startingAfter } : {}) } });
            const items = this.items(res);
            for (const c of items)
                out.push({
                    id: Number(c.id), name: String(c.name ?? `Curso ${c.id}`), active: c.active !== false,
                    url: c.domainName && c.path ? `https://${c.domainName}/school/course/${c.path}` : '',
                });
            if (!res?.hasMore || !items.length)
                break;
            startingAfter = Number(items[items.length - 1].id);
        }
        return out.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    }
    courseTagName(courseId) { return `factuign-acceso-curso-${courseId}`; }
    async ensureCourseTagAndRule(key, session, courseId) {
        const tagName = this.courseTagName(courseId);
        const tags = this.items(await this.tool(key, session, 'get_tags', { data: { query: tagName, limit: 100 } }));
        let tagId = tags.find((t) => String(t.name).toLowerCase() === tagName)?.id;
        if (!tagId) {
            const t = await this.tool(key, session, 'create_tag', { data: { name: tagName } });
            tagId = t?.id ?? t?.tag?.id;
        }
        if (!tagId)
            throw new Error('Systeme.io no devolvió el id de la etiqueta de acceso');
        const rules = this.items(await this.tool(key, session, 'get_automation_rules', { data: { triggerType: 'tag_added', triggerTagId: tagId, limit: 10 } }));
        if (!rules.length) {
            await this.tool(key, session, 'create_automation_rule', { data: {
                    triggers: [{ type: 'tag_added', details: { tagId } }],
                    actions: [{ type: 'enroll_in_course', details: { courseId, courseAccessType: 'full_access' } }],
                } });
            this.logger.log(`Systeme.io: creada la regla «etiqueta ${tagName} → acceso al curso ${courseId}»`);
        }
        return tagId;
    }
    async prepareCourseAccess(courseId) {
        const key = this.key();
        if (!key)
            return { ok: false, error: 'sin MCP key' };
        try {
            const session = await this.open(key);
            await this.ensureCourseTagAndRule(key, session, courseId);
            return { ok: true, tag: this.courseTagName(courseId) };
        }
        catch (e) {
            this.logger.error(`Systeme.io prepareCourseAccess: ${e.message}`);
            return { ok: false, error: e.message };
        }
    }
    async grantCourseAccess(c, courseId) {
        const key = this.key();
        if (!key)
            return { ok: false, error: 'sin MCP key' };
        if (!c.email)
            return { ok: false, error: 'el cliente no tiene email' };
        try {
            const session = await this.open(key);
            const tagId = await this.ensureCourseTagAndRule(key, session, courseId);
            const found = this.items(await this.tool(key, session, 'get_contacts', { data: { email: c.email, limit: 10 } }));
            let contactId = found[0]?.id;
            if (!contactId) {
                const [first, ...rest] = (c.name ?? '').trim().split(/\s+/);
                const fields = [
                    first ? { slug: 'first_name', value: first } : null,
                    rest.length ? { slug: 'surname', value: rest.join(' ') } : null,
                    c.phone ? { slug: 'phone_number', value: c.phone } : null,
                ].filter(Boolean);
                const res = await this.tool(key, session, 'create_contact', { data: { email: c.email, locale: 'es', fields } });
                contactId = res?.id ?? res?.contact?.id;
            }
            if (!contactId)
                return { ok: false, error: 'Systeme.io no devolvió el id del contacto' };
            try {
                await this.tool(key, session, 'assign_contact_tag', { contactId, tagId });
            }
            catch (e) {
                if (!/already|ya /i.test(e.message))
                    throw e;
            }
            this.logger.log(`Systeme.io: acceso al curso ${courseId} para el contacto #${contactId}`);
            return { ok: true };
        }
        catch (e) {
            this.logger.error(`Systeme.io grantCourseAccess: ${e.message}`);
            return { ok: false, error: e.message };
        }
    }
};
exports.SystemeMcpService = SystemeMcpService;
exports.SystemeMcpService = SystemeMcpService = SystemeMcpService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [config_1.ConfigService])
], SystemeMcpService);
//# sourceMappingURL=systeme-mcp.service.js.map