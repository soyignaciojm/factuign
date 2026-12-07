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
var WebhooksService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.WebhooksService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const stripe_1 = __importDefault(require("stripe"));
const payments_service_1 = require("../payments/payments.service");
const supabase_service_1 = require("../../common/supabase.service");
let WebhooksService = WebhooksService_1 = class WebhooksService {
    config;
    payments;
    sb;
    logger = new common_1.Logger(WebhooksService_1.name);
    constructor(config, payments, sb) {
        this.config = config;
        this.payments = payments;
        this.sb = sb;
    }
    async handleStripe(rawBody, signature, tenantId) {
        const secret = this.config.get('STRIPE_WEBHOOK_SECRET');
        if (!secret) {
            this.logger.warn('STRIPE_WEBHOOK_SECRET not set — skipping signature verification');
        }
        let event;
        try {
            const stripe = new stripe_1.default(this.config.get('STRIPE_SECRET_KEY') ?? '', { apiVersion: '2026-05-27.dahlia' });
            event = secret
                ? stripe.webhooks.constructEvent(rawBody, signature, secret)
                : JSON.parse(rawBody.toString());
        }
        catch (err) {
            this.logger.error(`Stripe webhook signature failed: ${err.message}`);
            throw new Error('Invalid signature');
        }
        await this.logWebhook(tenantId, 'stripe', event.type, event, true);
        const handled = [
            'payment_intent.succeeded',
            'payment_intent.payment_failed',
            'charge.refunded',
            'charge.dispute.created',
            'checkout.session.completed',
        ];
        if (handled.includes(event.type)) {
            await this.payments.handleStripeEvent(tenantId, event);
        }
        else {
            this.logger.log(`Stripe event not handled: ${event.type}`);
        }
    }
    async logWebhook(tenantId, source, type, payload, validSig) {
        await this.sb.client.from('webhook_log').insert({
            tenant_id: tenantId,
            source,
            webhook_type: type,
            payload,
            is_valid_sig: validSig,
            status: 'success',
            processed_at: new Date().toISOString(),
        });
    }
    async getWebhookLogs(tenantId, query) {
        return this.sb.paginate('webhook_log', tenantId, {
            page: query.page, limit: query.limit, sort: 'created_at:desc',
        }, '*', q => query.source ? q.eq('source', query.source) : q);
    }
};
exports.WebhooksService = WebhooksService;
exports.WebhooksService = WebhooksService = WebhooksService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [config_1.ConfigService,
        payments_service_1.PaymentsService,
        supabase_service_1.SupabaseService])
], WebhooksService);
//# sourceMappingURL=webhooks.service.js.map