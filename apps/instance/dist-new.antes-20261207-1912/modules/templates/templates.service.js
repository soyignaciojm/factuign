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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TemplatesService = exports.DEFAULT_VARIABLES = void 0;
const common_1 = require("@nestjs/common");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const supabase_service_1 = require("../../common/supabase.service");
const axios_1 = __importDefault(require("axios"));
const config_1 = require("@nestjs/config");
exports.DEFAULT_VARIABLES = [
    { key: '{{cliente_nombre}}', label: 'Nombre del cliente', required: true },
    { key: '{{cliente_email}}', label: 'Email del cliente', required: false },
    { key: '{{cliente_empresa}}', label: 'Empresa del cliente', required: false },
    { key: '{{cliente_nif}}', label: 'CIF/NIF del cliente', required: false },
    { key: '{{numero_factura}}', label: 'Número de documento', required: true },
    { key: '{{monto_total}}', label: 'Importe total', required: true },
    { key: '{{monto_subtotal}}', label: 'Subtotal sin IVA', required: false },
    { key: '{{iva_porcentaje}}', label: 'Porcentaje IVA', required: false },
    { key: '{{fecha_emision}}', label: 'Fecha de emisión', required: false },
    { key: '{{fecha_vencimiento}}', label: 'Fecha de vencimiento', required: false },
    { key: '{{proyecto_nombre}}', label: 'Nombre del proyecto', required: false },
    { key: '{{link_pago}}', label: 'Link de pago Stripe', required: false },
    { key: '{{empresa_nombre}}', label: 'Nombre de tu empresa', required: false },
    { key: '{{empresa_nif}}', label: 'CIF/NIF de tu empresa', required: false },
];
let TemplatesService = class TemplatesService {
    sb;
    config;
    client;
    constructor(sb, config, client) {
        this.sb = sb;
        this.config = config;
        this.client = client;
    }
    list(tenantId, q) {
        return this.sb.paginate('templates', tenantId, { ...q, searchFields: ['name'] }, '*', (query) => q.type ? query.eq('type', q.type) : query);
    }
    get(tenantId, id) {
        return this.sb.findOne('templates', id, tenantId);
    }
    async create(tenantId, userId, dto) {
        if (dto.is_default) {
            await this.client.from('templates')
                .update({ is_default: false })
                .eq('tenant_id', tenantId).eq('type', dto.type);
        }
        return this.sb.create('templates', {
            ...dto,
            tenant_id: tenantId,
            created_by: userId,
            version: 1,
            is_active: true,
            variables: dto.variables ?? exports.DEFAULT_VARIABLES,
        });
    }
    async update(tenantId, id, dto) {
        if (dto.is_default && dto.type) {
            await this.client.from('templates')
                .update({ is_default: false })
                .eq('tenant_id', tenantId).eq('type', dto.type).neq('id', id);
        }
        const current = await this.sb.findOne('templates', id, tenantId);
        const versionBump = dto.html_content && dto.html_content !== current.html_content
            ? { version: (current.version ?? 1) + 1 } : {};
        return this.sb.update('templates', id, tenantId, { ...dto, ...versionBump });
    }
    remove(tenantId, id) {
        return this.sb.remove('templates', id, tenantId);
    }
    async listYCloud() {
        const key = process.env.YCLOUD_API_KEY || this.config.get('YCLOUD_API_KEY');
        if (!key)
            return [];
        try {
            const res = await axios_1.default.get('https://api.ycloud.com/v2/whatsapp/templates', { headers: { 'X-API-Key': key } });
            return (res.data?.items ?? []).filter((t) => t.status === 'APPROVED');
        }
        catch {
            return [];
        }
    }
    getDefaultVariables() { return exports.DEFAULT_VARIABLES; }
};
exports.TemplatesService = TemplatesService;
exports.TemplatesService = TemplatesService = __decorate([
    (0, common_1.Injectable)(),
    __param(2, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService,
        config_1.ConfigService,
        supabase_js_1.SupabaseClient])
], TemplatesService);
//# sourceMappingURL=templates.service.js.map