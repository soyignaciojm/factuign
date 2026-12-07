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
var PaymentsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.PaymentsService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const supabase_js_1 = require("@supabase/supabase-js");
const stripe_1 = __importDefault(require("stripe"));
const supabase_provider_1 = require("../../config/supabase.provider");
const supabase_service_1 = require("../../common/supabase.service");
let PaymentsService = PaymentsService_1 = class PaymentsService {
    config;
    sb;
    client;
    logger = new common_1.Logger(PaymentsService_1.name);
    stripe = null;
    constructor(config, sb, client) {
        this.config = config;
        this.sb = sb;
        this.client = client;
        const key = config.get('STRIPE_SECRET_KEY');
        if (key)
            this.stripe = new stripe_1.default(key, { apiVersion: '2026-05-27.dahlia' });
    }
    getStripe() {
        if (!this.stripe)
            throw new common_1.BadRequestException('Stripe not configured. Add STRIPE_SECRET_KEY in Settings → Integrations.');
        return this.stripe;
    }
    async createPaymentIntent(tenantId, invoiceId) {
        const stripe = this.getStripe();
        const invoice = await this.sb.findOne('invoices', invoiceId, tenantId, '*, client:clients(name,email)');
        if (invoice.stripe_payment_intent_id) {
            const existing = await stripe.paymentIntents.retrieve(invoice.stripe_payment_intent_id);
            return { client_secret: existing.client_secret, payment_intent_id: existing.id, payment_link: invoice.stripe_payment_link };
        }
        const amount = Math.round(invoice.total * 100);
        const pi = await stripe.paymentIntents.create({
            amount,
            currency: (invoice.currency ?? 'EUR').toLowerCase(),
            description: `${invoice.invoice_number} — ${invoice.client?.name ?? ''}`,
            metadata: { invoice_id: invoiceId, tenant_id: tenantId },
            receipt_email: invoice.client?.email,
        });
        const appUrl = this.config.get('APP_URL', 'http://localhost:4000');
        const paymentLink = `${appUrl}/pay/${invoiceId}?pi=${pi.client_secret}`;
        await this.client.from('invoices')
            .update({ stripe_payment_intent_id: pi.id, stripe_payment_link: paymentLink })
            .eq('id', invoiceId);
        this.logger.log(`Payment Intent created: ${pi.id} for invoice ${invoice.invoice_number}`);
        return { client_secret: pi.client_secret, payment_intent_id: pi.id, payment_link: paymentLink };
    }
    async handleStripeEvent(tenantId, event) {
        const { data: { object: obj } } = event;
        if (event.type === 'checkout.session.completed') {
            const invoiceId = obj.metadata?.invoice_id;
            if (!invoiceId)
                return;
            await this.client.from('stripe_events').upsert({
                tenant_id: tenantId, stripe_event_id: event.id, event_type: event.type,
                invoice_id: invoiceId, amount: obj.amount_total ? obj.amount_total / 100 : null,
                currency: obj.currency?.toUpperCase(), payload: event,
                processed: true, processed_at: new Date().toISOString(),
            }, { onConflict: 'stripe_event_id' });
            await this.client.from('invoices')
                .update({ status: 'paid', paid_at: new Date().toISOString(), updated_at: new Date().toISOString() })
                .eq('id', invoiceId).eq('tenant_id', tenantId);
            this.logger.log(`Invoice ${invoiceId} → paid via checkout.session.completed`);
            return;
        }
        const pi = obj;
        const invoiceId = pi.metadata?.invoice_id;
        if (!invoiceId)
            return;
        const phase = pi.metadata?.payment_phase;
        let newStatus = null;
        if (event.type === 'payment_intent.succeeded') {
            if (phase === 'deposit') {
                newStatus = 'partially_paid';
            }
            else {
                newStatus = 'paid';
            }
        }
        else if (event.type === 'payment_intent.payment_failed') {
            newStatus = 'overdue';
        }
        else if (event.type === 'charge.refunded') {
            newStatus = 'refunded';
        }
        await this.client.from('stripe_events').upsert({
            tenant_id: tenantId,
            stripe_event_id: event.id,
            event_type: event.type,
            invoice_id: invoiceId,
            amount: pi.amount ? pi.amount / 100 : null,
            currency: pi.currency?.toUpperCase(),
            payload: event,
            processed: !!newStatus,
            processed_at: newStatus ? new Date().toISOString() : null,
        }, { onConflict: 'stripe_event_id' });
        if (newStatus) {
            const extra = {};
            if (newStatus === 'paid')
                extra.paid_at = new Date().toISOString();
            await this.client.from('invoices')
                .update({ status: newStatus, ...extra, updated_at: new Date().toISOString() })
                .eq('id', invoiceId).eq('tenant_id', tenantId);
            this.logger.log(`Invoice ${invoiceId} → ${newStatus} (${event.type}, phase=${phase ?? 'full'})`);
        }
    }
    async listTransactions(tenantId, query) {
        const page = query.page ? parseInt(query.page) : 1;
        const limit = Math.min(query.limit ? parseInt(query.limit) : 20, 100);
        const from = (page - 1) * limit;
        const { data, error, count } = await this.client
            .from('stripe_events')
            .select('*, invoice:invoices(invoice_number,total,currency,client:clients(name))', { count: 'exact' })
            .eq('tenant_id', tenantId)
            .order('created_at', { ascending: false })
            .range(from, from + limit - 1);
        if (error)
            throw new common_1.BadRequestException(error.message);
        return { data: data ?? [], total: count ?? 0, page, limit };
    }
    async verifyPayment(tenantId, invoiceId) {
        const stripe = this.getStripe();
        const { data: invoice, error } = await this.client
            .from('invoices')
            .select('id, invoice_number, status, total, currency, stripe_payment_intent_id, stripe_payment_link, payment_link')
            .eq('id', invoiceId)
            .eq('tenant_id', tenantId)
            .single();
        if (error || !invoice)
            throw new common_1.BadRequestException('Factura no encontrada');
        const hasPaymentRef = invoice.stripe_payment_intent_id || invoice.stripe_payment_link || invoice.payment_link;
        if (!hasPaymentRef) {
            throw new common_1.BadRequestException('Esta factura no tiene ningún método de pago Stripe vinculado');
        }
        if (invoice.stripe_payment_intent_id) {
            const pi = await stripe.paymentIntents.retrieve(invoice.stripe_payment_intent_id);
            this.logger.log(`Verify PI ${pi.id} for ${invoice.invoice_number}: status=${pi.status}`);
            if (pi.status === 'succeeded' && invoice.status !== 'paid') {
                await this._markInvoicePaid(tenantId, invoiceId, pi.id, pi.amount / 100, pi.currency, pi, 'payment_intent.succeeded');
                return { synced: true, pi_status: pi.status, invoice_status: 'paid' };
            }
            if (pi.status !== 'succeeded' && invoice.status !== 'paid') {
                const paid = await this.findSucceededIntent(invoiceId, invoice.invoice_number);
                if (paid) {
                    this.logger.log(`Verify ${invoice.invoice_number}: el PI guardado está ${pi.status}, pero ${paid.id} sí está cobrado`);
                    await this._markInvoicePaid(tenantId, invoiceId, paid.id, paid.amount / 100, paid.currency, paid, 'payment_intent.succeeded', new Date(paid.created * 1000).toISOString());
                    await this.client.from('invoices').update({ stripe_payment_intent_id: paid.id }).eq('id', invoiceId).eq('tenant_id', tenantId);
                    return { synced: true, pi_status: 'succeeded', invoice_status: 'paid' };
                }
            }
            return { synced: false, pi_status: pi.status, invoice_status: invoice.status };
        }
        const since = Math.floor(Date.now() / 1000) - 60 * 24 * 3600;
        const currency = (invoice.currency ?? 'EUR').toLowerCase();
        const amountCents = Math.round(invoice.total * 100);
        const sessions = await stripe.checkout.sessions.list({
            limit: 100,
            created: { gte: since },
            expand: ['data.payment_intent'],
        });
        const match = sessions.data.find(s => s.status === 'complete' &&
            s.amount_total === amountCents &&
            s.currency === currency);
        this.logger.log(`Verify payment link for ${invoice.invoice_number}: found=${!!match}`);
        if (match && invoice.status !== 'paid') {
            const pi = match.payment_intent;
            const piId = pi?.id ?? `session_${match.id}`;
            const amount = (match.amount_total ?? amountCents) / 100;
            await this._markInvoicePaid(tenantId, invoiceId, piId, amount, currency, match, 'checkout.session.completed');
            if (pi?.id) {
                await this.client.from('invoices')
                    .update({ stripe_payment_intent_id: pi.id })
                    .eq('id', invoiceId).eq('tenant_id', tenantId);
            }
            return { synced: true, session_id: match.id, invoice_status: 'paid' };
        }
        if (match && invoice.status === 'paid') {
            return { synced: false, already_paid: true, invoice_status: 'paid' };
        }
        return { synced: false, invoice_status: invoice.status, message: 'No se encontró ninguna sesión de pago completada en Stripe en los últimos 60 días con el mismo importe.' };
    }
    async findSucceededIntent(invoiceId, invoiceNumber) {
        const stripe = this.getStripe();
        let seen = 0;
        for await (const pi of stripe.paymentIntents.list({ limit: 100 })) {
            if (pi.status === 'succeeded' && (pi.metadata?.invoice_id === invoiceId ||
                (!!invoiceNumber && String(pi.description ?? '').includes(invoiceNumber))))
                return pi;
            if (++seen >= 1000)
                break;
        }
        return null;
    }
    async _markInvoicePaid(tenantId, invoiceId, stripeRef, amount, currency, payload, eventType, paidAt) {
        await this.client.from('invoices')
            .update({ status: 'paid', paid_at: paidAt ?? new Date().toISOString(), updated_at: new Date().toISOString() })
            .eq('id', invoiceId).eq('tenant_id', tenantId);
        await this.client.from('stripe_events').upsert({
            tenant_id: tenantId,
            stripe_event_id: `manual_verify_${stripeRef}`,
            event_type: eventType,
            invoice_id: invoiceId,
            amount,
            currency: currency.toUpperCase(),
            payload,
            processed: true,
            processed_at: new Date().toISOString(),
        }, { onConflict: 'stripe_event_id' });
        this.logger.log(`Invoice ${invoiceId} → paid (manual verify, ref=${stripeRef})`);
    }
    async getBalance() {
        const stripe = this.getStripe();
        const balance = await stripe.balance.retrieve();
        return {
            available: balance.available.map(b => ({ amount: b.amount / 100, currency: b.currency.toUpperCase() })),
            pending: balance.pending.map(b => ({ amount: b.amount / 100, currency: b.currency.toUpperCase() })),
        };
    }
    async getLedger(tenantId) {
        const stripe = this.getStripe();
        const MAX = 2000;
        const txns = [];
        for await (const t of stripe.balanceTransactions.list({ limit: 100, expand: ['data.source'] })) {
            txns.push(t);
            if (txns.length >= MAX)
                break;
        }
        const intents = [];
        for await (const pi of stripe.paymentIntents.list({ limit: 100 })) {
            if (pi.status !== 'succeeded')
                intents.push(pi);
            if (intents.length >= 500)
                break;
        }
        const [account, balance] = await Promise.all([stripe.accounts.retrieve(), stripe.balance.retrieve()]);
        const { data: invoices } = await this.client
            .from('invoices').select('id, invoice_number, status, total, currency, stripe_payment_intent_id, payment_plan_deposit_pi, client:clients(name)')
            .eq('tenant_id', tenantId);
        const inv = (invoices ?? []);
        const findInvoice = (src) => {
            const pi = typeof src?.payment_intent === 'string' ? src.payment_intent : src?.payment_intent?.id;
            const desc = String(src?.description ?? '');
            return inv.find(i => i.id === src?.metadata?.invoice_id)
                ?? (pi ? inv.find(i => i.stripe_payment_intent_id === pi || i.payment_plan_deposit_pi === pi) : undefined)
                ?? inv.find(i => i.invoice_number && desc.includes(i.invoice_number));
        };
        const cents = (n) => Math.round(n) / 100;
        const iso = (ts) => new Date(ts * 1000).toISOString();
        const rows = [];
        for (const t of txns) {
            const src = t.source && typeof t.source === 'object' ? t.source : null;
            const base = { date: iso(t.created), currency: String(t.currency).toUpperCase() };
            if (t.type === 'charge' || t.type === 'payment') {
                const invoice = findInvoice(src);
                const desc = String(src?.description ?? t.description ?? '');
                const external = /subscription|offers?:|systeme/i.test(desc) || !!src?.invoice;
                const category = invoice ? 'invoices' : external ? 'subscriptions' : 'other_income';
                const label = invoice ? `Factura ${invoice.invoice_number}` : (desc || src?.calculated_statement_descriptor || 'Cobro sin descripción');
                rows.push({
                    ...base, id: t.id, category, label,
                    detail: [invoice?.client?.name ?? src?.billing_details?.name, src?.payment_method_details?.type === 'card' ? 'Tarjeta' : src?.payment_method_details?.type === 'link' ? 'Link' : src?.payment_method_details?.type]
                        .filter(Boolean).join(' · '),
                    amount: cents(t.amount), fee: cents(t.fee), net: cents(t.net),
                    original_amount: src?.amount != null ? cents(src.amount) : null,
                    original_currency: src?.currency ? String(src.currency).toUpperCase() : null,
                    invoice_number: invoice?.invoice_number ?? null,
                    mismatch: invoice && !['paid', 'partially_paid', 'refunded'].includes(invoice.status) ? invoice.status : null,
                });
                if (t.fee) {
                    rows.push({
                        ...base, id: `${t.id}_fee`, category: 'fees',
                        label: `Comisión del cobro: ${label}`,
                        detail: (t.fee_details ?? []).map((f) => `${f.description ?? f.type} ${cents(f.amount).toFixed(2)}`).join(' · '),
                        amount: -cents(t.fee), fee: 0, net: -cents(t.fee), original_amount: null, original_currency: null, invoice_number: null, mismatch: null,
                    });
                }
            }
            else if (t.type === 'payout') {
                rows.push({ ...base, id: t.id, category: 'payouts', label: 'Transferencia a tu banco',
                    detail: src?.arrival_date ? `Llegada: ${iso(src.arrival_date).slice(0, 10)}` : '',
                    amount: cents(t.amount), fee: 0, net: cents(t.net), original_amount: null, original_currency: null, invoice_number: null, mismatch: null });
            }
            else if (/refund|dispute|chargeback/.test(t.type)) {
                rows.push({ ...base, id: t.id, category: 'refunds', label: t.description || (t.type.includes('dispute') ? 'Disputa' : 'Reembolso'), detail: '',
                    amount: cents(t.amount), fee: cents(t.fee), net: cents(t.net), original_amount: null, original_currency: null, invoice_number: null, mismatch: null });
            }
            else if (/fee|tax/.test(t.type)) {
                rows.push({ ...base, id: t.id, category: 'fees', label: t.description || 'Cuota de Stripe', detail: '',
                    amount: cents(t.amount), fee: 0, net: cents(t.net), original_amount: null, original_currency: null, invoice_number: null, mismatch: null });
            }
            else {
                rows.push({ ...base, id: t.id, category: 'other', label: t.description || t.type, detail: t.type,
                    amount: cents(t.amount), fee: cents(t.fee), net: cents(t.net), original_amount: null, original_currency: null, invoice_number: null, mismatch: null });
            }
        }
        const incomplete = intents.map(pi => {
            const invoice = findInvoice(pi);
            return {
                id: pi.id, date: iso(pi.created),
                label: invoice ? `Factura ${invoice.invoice_number}` : (pi.description || 'Pago sin descripción'),
                detail: invoice?.client?.name ?? '',
                amount: cents(pi.amount), currency: String(pi.currency).toUpperCase(),
                status: pi.status === 'canceled' ? 'Cancelado' : pi.status === 'requires_payment_method' ? 'Sin pagar (abandonado o tarjeta rechazada)' : pi.status === 'processing' ? 'En proceso' : pi.status,
            };
        });
        const sum = (cat) => rows.filter(r => (Array.isArray(cat) ? cat.includes(r.category) : r.category === cat)).reduce((a, r) => a + r.amount, 0);
        const income = sum(['invoices', 'subscriptions', 'other_income']);
        const fees = sum('fees');
        const round = (n) => Math.round(n * 100) / 100;
        return {
            account: {
                name: account?.business_profile?.name ?? account?.settings?.dashboard?.display_name ?? '',
                currency: String(account?.default_currency ?? 'usd').toUpperCase(),
                live: !!account?.charges_enabled,
            },
            balance: {
                available: balance.available.map((b) => ({ amount: b.amount / 100, currency: b.currency.toUpperCase() })),
                pending: balance.pending.map((b) => ({ amount: b.amount / 100, currency: b.currency.toUpperCase() })),
            },
            totals: {
                income: round(income), fees: round(fees), refunds: round(sum('refunds')),
                net: round(income + fees + sum('refunds') + sum('other')),
                payouts: round(sum('payouts')),
            },
            truncated: txns.length >= MAX,
            rows,
            incomplete,
        };
    }
};
exports.PaymentsService = PaymentsService;
exports.PaymentsService = PaymentsService = PaymentsService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(2, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [config_1.ConfigService,
        supabase_service_1.SupabaseService,
        supabase_js_1.SupabaseClient])
], PaymentsService);
//# sourceMappingURL=payments.service.js.map