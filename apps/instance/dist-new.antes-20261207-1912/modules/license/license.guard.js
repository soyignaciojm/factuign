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
Object.defineProperty(exports, "__esModule", { value: true });
exports.LicenseGuard = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const license_service_1 = require("./license.service");
const public_decorator_1 = require("../auth/decorators/public.decorator");
let LicenseGuard = class LicenseGuard {
    license;
    reflector;
    constructor(license, reflector) {
        this.license = license;
        this.reflector = reflector;
    }
    canActivate(context) {
        const isPublic = this.reflector.getAllAndOverride(public_decorator_1.IS_PUBLIC_KEY, [
            context.getHandler(), context.getClass(),
        ]);
        if (isPublic)
            return true;
        const req = context.switchToHttp().getRequest();
        if (req.url?.includes('/health') || req.url?.includes('/license'))
            return true;
        if (this.license.isBlocked()) {
            throw new common_1.ForbiddenException({
                code: 'LICENSE_EXPIRED',
                message: 'Tu suscripción ha vencido. Renueva en factuign.com para continuar.',
                status: this.license.getStatus(),
            });
        }
        return true;
    }
};
exports.LicenseGuard = LicenseGuard;
exports.LicenseGuard = LicenseGuard = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [license_service_1.LicenseService,
        core_1.Reflector])
], LicenseGuard);
//# sourceMappingURL=license.guard.js.map