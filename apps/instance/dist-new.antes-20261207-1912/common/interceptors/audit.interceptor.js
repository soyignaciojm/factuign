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
exports.AuditInterceptor = void 0;
const common_1 = require("@nestjs/common");
const operators_1 = require("rxjs/operators");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
const AUDITED_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SKIP_PATHS = ['/auth/', '/health', '/webhooks/'];
let AuditInterceptor = class AuditInterceptor {
    sb;
    constructor(sb) {
        this.sb = sb;
    }
    intercept(context, next) {
        const req = context.switchToHttp().getRequest();
        const { method, url, user } = req;
        if (!AUDITED_METHODS.has(method) || SKIP_PATHS.some(p => url.includes(p)) || !user) {
            return next.handle();
        }
        return next.handle().pipe((0, operators_1.tap)({
            next: async () => {
                try {
                    const action = method === 'POST' ? 'create'
                        : method === 'DELETE' ? 'delete' : 'update';
                    const segments = url.split('/').filter(Boolean);
                    const table = segments[1] ?? 'unknown';
                    const recordId = segments[2] ?? '*';
                    await this.sb.from('audit_log').insert({
                        tenant_id: user.tenantId,
                        user_id: user.id,
                        action,
                        table_name: table,
                        record_id: recordId,
                        ip_address: req.ip,
                        user_agent: req.headers['user-agent']?.slice(0, 200),
                    });
                }
                catch { }
            },
        }));
    }
};
exports.AuditInterceptor = AuditInterceptor;
exports.AuditInterceptor = AuditInterceptor = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient])
], AuditInterceptor);
//# sourceMappingURL=audit.interceptor.js.map