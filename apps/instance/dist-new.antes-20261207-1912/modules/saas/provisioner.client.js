"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var ProvisionerClient_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProvisionerClient = exports.ProvisionerError = void 0;
exports.provSigningString = provSigningString;
const common_1 = require("@nestjs/common");
const crypto_1 = require("crypto");
const axios_1 = __importDefault(require("axios"));
class ProvisionerError extends Error {
    status;
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}
exports.ProvisionerError = ProvisionerError;
function provSigningString(ts, nonce, method, path, body) {
    return `${ts}.${nonce}.${method.toUpperCase()}.${path}.${(0, crypto_1.createHash)('sha256').update(body).digest('hex')}`;
}
let ProvisionerClient = ProvisionerClient_1 = class ProvisionerClient {
    logger = new common_1.Logger(ProvisionerClient_1.name);
    base() { return String(process.env.SAAS_PROV_URL ?? '').replace(/\/+$/, ''); }
    secret() { return String(process.env.SAAS_PROV_SECRET ?? ''); }
    configured() { return !!this.base() && this.secret().length >= 32; }
    async call(method, path, data, timeout = 60000) {
        if (!this.configured())
            throw new ProvisionerError('El servidor de instalaciones no está configurado (SAAS_PROV_URL y SAAS_PROV_SECRET).', 503);
        const body = data === undefined ? '' : JSON.stringify(data);
        const ts = String(Math.floor(Date.now() / 1000));
        const nonce = (0, crypto_1.randomBytes)(16).toString('hex');
        const signature = (0, crypto_1.createHmac)('sha256', this.secret()).update(provSigningString(ts, nonce, method, path, body)).digest('hex');
        try {
            const res = await axios_1.default.request({
                method, url: this.base() + path, data: body || undefined, timeout,
                headers: { 'Content-Type': 'application/json', 'X-Prov-Timestamp': ts, 'X-Prov-Nonce': nonce, 'X-Prov-Signature': signature },
                transformRequest: [(d) => d], validateStatus: () => true,
            });
            if (res.status >= 400)
                throw new ProvisionerError(String(res.data?.error ?? `respuesta ${res.status}`), res.status);
            return res.data;
        }
        catch (err) {
            if (err instanceof ProvisionerError)
                throw err;
            this.logger.warn(`${method} ${path}: ${err.message}`);
            throw new ProvisionerError('No se ha podido contactar con el servidor de instalaciones.', 502);
        }
    }
    capacity() { return this.call('GET', '/capacity', undefined, 30000); }
    list() { return this.call('GET', '/instances', undefined, 60000); }
    status(slug) { return this.call('GET', `/instances/${slug}`, undefined, 30000); }
    create(p) { return this.call('POST', '/instances', p); }
    retry(slug) { return this.call('POST', `/instances/${slug}/retry`, {}); }
    restart(slug) { return this.call('POST', `/instances/${slug}/restart`, {}, 200000); }
    stop(slug) { return this.call('POST', `/instances/${slug}/stop`, {}, 200000); }
    start(slug) { return this.call('POST', `/instances/${slug}/start`, {}, 200000); }
    backup(slug) { return this.call('POST', `/instances/${slug}/backup`, {}, 900000); }
    setLicense(slug, license_key) { return this.call('POST', `/instances/${slug}/license`, { license_key }, 200000); }
    accessLink(slug, type) { return this.call('POST', `/instances/${slug}/access-link`, { type }, 30000); }
    remove(slug) { return this.call('DELETE', `/instances/${slug}`, { confirm: slug }, 320000); }
};
exports.ProvisionerClient = ProvisionerClient;
exports.ProvisionerClient = ProvisionerClient = ProvisionerClient_1 = __decorate([
    (0, common_1.Injectable)()
], ProvisionerClient);
//# sourceMappingURL=provisioner.client.js.map