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
var LicenseService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.LicenseService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const crypto_1 = require("crypto");
const axios_1 = __importDefault(require("axios"));
let LicenseService = LicenseService_1 = class LicenseService {
    config;
    logger = new common_1.Logger(LicenseService_1.name);
    status = 'unconfigured';
    payload = null;
    lastCheck = null;
    checkInterval = null;
    constructor(config) {
        this.config = config;
    }
    async onModuleInit() {
        await this.checkLicense();
        const intervalH = this.config.get('LICENSE_CHECK_INTERVAL_H', 24);
        this.checkInterval = setInterval(() => this.checkLicense(), intervalH * 60 * 60 * 1000);
    }
    async checkLicense() {
        const licenseKey = this.config.get('LICENSE_KEY', '');
        const publicKey = this.config.get('LICENSE_PUBLIC_KEY', '').replace(/\\n/g, '\n');
        const cpUrl = this.config.get('CONTROL_PLANE_URL', '');
        const graceH = this.config.get('LICENSE_GRACE_PERIOD_H', 72);
        if (!licenseKey || !publicKey) {
            this.status = 'unconfigured';
            this.logger.warn('License not configured — running in unconfigured mode');
            return this.status;
        }
        const decoded = this.verifyJwt(licenseKey, publicKey);
        if (!decoded) {
            this.logger.error('License signature invalid');
            this.status = 'expired';
            return this.status;
        }
        this.payload = decoded;
        const validUntil = new Date(decoded.valid_until);
        const now = new Date();
        const diffH = (validUntil.getTime() - now.getTime()) / (1000 * 60 * 60);
        if (diffH <= 0) {
            const graceCutoff = this.lastCheck
                ? new Date(this.lastCheck.getTime() + graceH * 60 * 60 * 1000)
                : null;
            this.status = (graceCutoff && now < graceCutoff) ? 'grace' : 'expired';
            this.logger.warn(`License expired (${diffH.toFixed(1)}h) — status: ${this.status}`);
            return this.status;
        }
        if (cpUrl) {
            try {
                const res = await axios_1.default.post(`${cpUrl}/api/licenses/verify`, { license_key: licenseKey }, { timeout: 8000, headers: { 'X-Instance-Id': decoded.instance_id } });
                if (res.data?.status === 'revoked') {
                    this.status = 'expired';
                    this.logger.error('License revoked by control-plane');
                    return this.status;
                }
                this.lastCheck = new Date();
            }
            catch {
                this.logger.warn('Control-plane unreachable — using local license check');
            }
        }
        this.status = 'valid';
        this.logger.log(`License valid until ${decoded.valid_until} (plan: ${decoded.plan})`);
        return this.status;
    }
    getStatus() { return this.status; }
    getPayload() { return this.payload; }
    isBlocked() { return this.status === 'expired'; }
    verifyJwt(token, publicKeyPem) {
        try {
            const parts = token.split('.');
            if (parts.length !== 3)
                return null;
            const [header, payload, signature] = parts;
            const data = `${header}.${payload}`;
            const sig = Buffer.from(signature, 'base64url');
            const verify = (0, crypto_1.createVerify)('RSA-SHA256');
            verify.update(data);
            if (!verify.verify(publicKeyPem, sig))
                return null;
            return JSON.parse(Buffer.from(payload, 'base64url').toString());
        }
        catch {
            return null;
        }
    }
};
exports.LicenseService = LicenseService;
exports.LicenseService = LicenseService = LicenseService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [config_1.ConfigService])
], LicenseService);
//# sourceMappingURL=license.service.js.map