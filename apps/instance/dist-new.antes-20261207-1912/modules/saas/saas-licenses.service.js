"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SaasLicensesService = void 0;
exports.readPem = readPem;
const common_1 = require("@nestjs/common");
const crypto_1 = require("crypto");
const b64 = (v) => Buffer.from(v).toString('base64url');
function readPem(raw) {
    const v = String(raw ?? '').trim().replace(/^"|"$/g, '');
    if (!v)
        return '';
    if (v.includes('BEGIN'))
        return v.replace(/\\n/g, '\n');
    const pem = Buffer.from(v, 'base64').toString('utf8');
    return pem.includes('BEGIN') ? pem : '';
}
let SaasLicensesService = class SaasLicensesService {
    privateKey() { return readPem(process.env.LICENSE_PRIVATE_KEY ?? ''); }
    configured() { return !!this.privateKey(); }
    publicKeyPem() {
        const prv = this.privateKey();
        if (!prv)
            return '';
        return (0, crypto_1.createPublicKey)(prv).export({ type: 'spki', format: 'pem' }).toString();
    }
    issue(p) {
        const prv = this.privateKey();
        if (!prv)
            throw new Error('Falta LICENSE_PRIVATE_KEY: no se pueden emitir licencias');
        const payload = {
            instance_id: p.instanceId,
            tenant_name: p.tenantName,
            plan: p.plan ?? (p.kind === 'trial' ? 'prueba' : 'suscripcion'),
            kind: p.kind,
            valid_until: p.validUntil.toISOString(),
            issued_at: new Date().toISOString(),
            ...(p.kind === 'trial' && p.deleteAfter ? { delete_after: p.deleteAfter.toISOString() } : {}),
        };
        const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
        const body = b64(JSON.stringify(payload));
        const signer = (0, crypto_1.createSign)('RSA-SHA256');
        signer.update(`${head}.${body}`);
        return `${head}.${body}.${signer.sign(prv).toString('base64url')}`;
    }
    verify(token) {
        try {
            const pub = this.publicKeyPem();
            const parts = String(token ?? '').split('.');
            if (!pub || parts.length !== 3)
                return null;
            const [head, body, sig] = parts;
            if (JSON.parse(Buffer.from(head, 'base64url').toString())?.alg !== 'RS256')
                return null;
            const v = (0, crypto_1.createVerify)('RSA-SHA256');
            v.update(`${head}.${body}`);
            if (!v.verify(pub, Buffer.from(sig, 'base64url')))
                return null;
            const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
            return typeof payload?.instance_id === 'string' ? payload : null;
        }
        catch {
            return null;
        }
    }
};
exports.SaasLicensesService = SaasLicensesService;
exports.SaasLicensesService = SaasLicensesService = __decorate([
    (0, common_1.Injectable)()
], SaasLicensesService);
//# sourceMappingURL=saas-licenses.service.js.map