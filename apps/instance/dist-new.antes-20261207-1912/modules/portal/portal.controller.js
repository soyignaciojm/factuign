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
exports.PortalController = void 0;
const common_1 = require("@nestjs/common");
const portal_service_1 = require("./portal.service");
const public_decorator_1 = require("../auth/decorators/public.decorator");
let PortalController = class PortalController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    getInvoice(id) {
        return this.svc.getPublicInvoice(id);
    }
    payInvoice(id) {
        return this.svc.createPortalPaymentIntent(id);
    }
    invoiceStatus(id) {
        return this.svc.getPaymentStatus(id);
    }
    getClientPortal(clientId) {
        return this.svc.getClientPortal(clientId);
    }
    getClientInvoice(clientId, invoiceId) {
        return this.svc.getClientInvoice(clientId, invoiceId);
    }
    getClientInvoicePdf(clientId, invoiceId) {
        return this.svc.getInvoicePdfUrl(clientId, invoiceId);
    }
    payClientInvoice(clientId, invoiceId) {
        return this.svc.createPortalPaymentIntent(invoiceId, clientId);
    }
    getClientQuotes(clientId) {
        return this.svc.getClientQuotes(clientId);
    }
    getClientQuote(clientId, quoteId) {
        return this.svc.getClientQuote(clientId, quoteId);
    }
    getQuotePdf(clientId, quoteId) {
        return this.svc.getQuotePdfUrl(clientId, quoteId);
    }
    getQuoteReportPdf(clientId, quoteId) {
        return this.svc.getQuoteReportPdf(clientId, quoteId);
    }
    acceptQuote(req, clientId, quoteId) {
        const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim()
            || req.headers['x-real-ip']
            || req.ip
            || 'desconocida';
        return this.svc.acceptQuote(clientId, quoteId, ip);
    }
};
exports.PortalController = PortalController;
__decorate([
    (0, common_1.Get)('i/:invoiceId'),
    (0, public_decorator_1.Public)(),
    __param(0, (0, common_1.Param)('invoiceId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], PortalController.prototype, "getInvoice", null);
__decorate([
    (0, common_1.Post)('i/:invoiceId/pay'),
    (0, public_decorator_1.Public)(),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    __param(0, (0, common_1.Param)('invoiceId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], PortalController.prototype, "payInvoice", null);
__decorate([
    (0, common_1.Get)('i/:invoiceId/status'),
    (0, public_decorator_1.Public)(),
    __param(0, (0, common_1.Param)('invoiceId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], PortalController.prototype, "invoiceStatus", null);
__decorate([
    (0, common_1.Get)('c/:clientId'),
    (0, public_decorator_1.Public)(),
    __param(0, (0, common_1.Param)('clientId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], PortalController.prototype, "getClientPortal", null);
__decorate([
    (0, common_1.Get)('c/:clientId/invoice/:invoiceId'),
    (0, public_decorator_1.Public)(),
    __param(0, (0, common_1.Param)('clientId')),
    __param(1, (0, common_1.Param)('invoiceId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], PortalController.prototype, "getClientInvoice", null);
__decorate([
    (0, common_1.Get)('c/:clientId/invoice/:invoiceId/pdf'),
    (0, public_decorator_1.Public)(),
    __param(0, (0, common_1.Param)('clientId')),
    __param(1, (0, common_1.Param)('invoiceId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], PortalController.prototype, "getClientInvoicePdf", null);
__decorate([
    (0, common_1.Post)('c/:clientId/invoice/:invoiceId/pay'),
    (0, public_decorator_1.Public)(),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    __param(0, (0, common_1.Param)('clientId')),
    __param(1, (0, common_1.Param)('invoiceId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], PortalController.prototype, "payClientInvoice", null);
__decorate([
    (0, common_1.Get)('c/:clientId/quotes'),
    (0, public_decorator_1.Public)(),
    __param(0, (0, common_1.Param)('clientId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], PortalController.prototype, "getClientQuotes", null);
__decorate([
    (0, common_1.Get)('c/:clientId/quote/:quoteId'),
    (0, public_decorator_1.Public)(),
    __param(0, (0, common_1.Param)('clientId')),
    __param(1, (0, common_1.Param)('quoteId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], PortalController.prototype, "getClientQuote", null);
__decorate([
    (0, common_1.Get)('c/:clientId/quote/:quoteId/pdf'),
    (0, public_decorator_1.Public)(),
    __param(0, (0, common_1.Param)('clientId')),
    __param(1, (0, common_1.Param)('quoteId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], PortalController.prototype, "getQuotePdf", null);
__decorate([
    (0, common_1.Get)('c/:clientId/quote/:quoteId/report-pdf'),
    (0, public_decorator_1.Public)(),
    __param(0, (0, common_1.Param)('clientId')),
    __param(1, (0, common_1.Param)('quoteId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], PortalController.prototype, "getQuoteReportPdf", null);
__decorate([
    (0, common_1.Post)('c/:clientId/quote/:quoteId/accept'),
    (0, public_decorator_1.Public)(),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Param)('clientId')),
    __param(2, (0, common_1.Param)('quoteId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String]),
    __metadata("design:returntype", void 0)
], PortalController.prototype, "acceptQuote", null);
exports.PortalController = PortalController = __decorate([
    (0, common_1.Controller)('portal'),
    __metadata("design:paramtypes", [portal_service_1.PortalService])
], PortalController);
//# sourceMappingURL=portal.controller.js.map