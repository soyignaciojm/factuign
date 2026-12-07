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
var SaasBillingService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.SaasBillingService = exports.SAAS_EVENTS = exports.CHECKOUT_BRAND = exports.SETUP_LABEL = void 0;
const common_1 = require("@nestjs/common");
const supabase_js_1 = require("@supabase/supabase-js");
const stripe_1 = __importDefault(require("stripe"));
const supabase_provider_1 = require("../../config/supabase.provider");
const invoices_service_1 = require("../invoices/invoices.service");
const notifications_service_1 = require("../notifications/notifications.service");
const admin_config_service_1 = require("../admin-config/admin-config.service");
const saas_service_1 = require("./saas.service");
const saas_util_1 = require("./saas.util");
const MARGIN_DAYS = 2;
exports.SETUP_LABEL = 'Configuración inicial';
exports.CHECKOUT_BRAND = { name: 'OneWay', background: '#ffffff', button: '#041c32', logo: '/marca/oneway-logo.png', icon: '/marca/icono-192.png' };
exports.SAAS_EVENTS = ['checkout.session.completed', 'invoice.paid', 'invoice.payment_failed', 'customer.subscription.deleted'];
let SaasBillingService = SaasBillingService_1 = class SaasBillingService {
    sb;
    saas;
    invoices;
    notifications;
    adminConfig;
    logger = new common_1.Logger(SaasBillingService_1.name);
    client = null;
    constructor(sb, saas, invoices, notifications, adminConfig) {
        this.sb = sb;
        this.saas = saas;
        this.invoices = invoices;
        this.notifications = notifications;
        this.adminConfig = adminConfig;
    }
    env(k) { return String(process.env[k] ?? '').trim(); }
    configured() { return !!this.env('STRIPE_SECRET_KEY') && !!this.env('SAAS_STRIPE_PRICE_ID'); }
    stripe() {
        const key = this.env('STRIPE_SECRET_KEY');
        if (!key)
            throw new common_1.ServiceUnavailableException('Stripe no está configurado.');
        if (!this.client || this.client.key !== key)
            this.client = { key, stripe: new stripe_1.default(key) };
        return this.client.stripe;
    }
    setupFee() { const n = Number(this.env('SAAS_SETUP_FEE').replace(',', '.')); return Number.isFinite(n) && n > 0 ? +n.toFixed(2) : 0; }
    setupOnYearly() { return this.env('SAAS_SETUP_FEE_YEARLY') === 'on'; }
    async price() {
        const id = this.env('SAAS_STRIPE_PRICE_ID');
        if (!id || !this.env('STRIPE_SECRET_KEY'))
            return { configured: false, can_setup: !!this.env('STRIPE_SECRET_KEY'), webhook: !!this.env('SAAS_STRIPE_WEBHOOK_SECRET') };
        const stripe = this.stripe();
        const p = await stripe.prices.retrieve(id, { expand: ['product'] });
        let year = null;
        const yearId = this.env('SAAS_STRIPE_PRICE_YEAR_ID');
        if (yearId) {
            try {
                const y = await stripe.prices.retrieve(yearId);
                if (y?.active !== false)
                    year = Number(y.unit_amount ?? 0) / 100;
            }
            catch (err) {
                this.logger.warn(`precio anual ${yearId}: ${err.message}`);
            }
        }
        return {
            configured: true, amount: Number(p.unit_amount ?? 0) / 100, currency: String(p.currency ?? 'eur').toUpperCase(),
            interval: p.recurring?.interval ?? 'month', product: p.product?.name ?? '',
            year, setup: this.setupFee(), setup_yearly: this.setupOnYearly(), webhook: !!this.env('SAAS_STRIPE_WEBHOOK_SECRET'),
        };
    }
    checkAmount(v, what, min) {
        const n = Number(String(v ?? '').replace(',', '.'));
        if (!Number.isFinite(n) || n < min || n > 100000)
            throw new common_1.BadRequestException(`${what}: escribe un importe entre ${min} y 100.000.`);
        return +n.toFixed(2);
    }
    async replacePrice(envKey, amount, interval, actor) {
        const stripe = this.stripe();
        const cents = Math.round(amount * 100);
        const currentId = this.env(envKey);
        const base = await stripe.prices.retrieve(currentId || this.env('SAAS_STRIPE_PRICE_ID'));
        if (currentId && Number(base.unit_amount) === cents && base.active !== false)
            return;
        const product = this.id(base.product);
        if (!product)
            throw new common_1.ServiceUnavailableException('No se ha encontrado el producto en Stripe.');
        const created = await stripe.prices.create({ product, unit_amount: cents, currency: base.currency, recurring: { interval }, metadata: { saas: 'licencia' } });
        await this.adminConfig.updateEnvVars({ [envKey]: created.id });
        try {
            if (interval === 'month')
                await stripe.products.update(product, { default_price: created.id });
            if (currentId)
                await stripe.prices.update(currentId, { active: false });
        }
        catch (err) {
            this.logger.warn(`precio anterior ${currentId}: ${err.message}`);
        }
        this.logger.log(`Precio ${interval === 'year' ? 'anual' : 'mensual'} de la suscripción: ${amount} ${String(base.currency).toUpperCase()} (${actor})`);
    }
    async setPrices(dto, actor) {
        if (!this.env('SAAS_STRIPE_PRICE_ID'))
            throw new common_1.ServiceUnavailableException('El cobro con Stripe todavía no está configurado.');
        const has = (v) => v !== undefined && v !== null && String(v).trim() !== '';
        const month = has(dto.amount) ? this.checkAmount(dto.amount, 'Cuota mensual', 1) : null;
        const year = has(dto.year) ? this.checkAmount(dto.year, 'Cuota anual', 1) : null;
        const setup = has(dto.setup) ? this.checkAmount(dto.setup, 'Configuración inicial', 0) : null;
        if (month !== null)
            await this.replacePrice('SAAS_STRIPE_PRICE_ID', month, 'month', actor);
        if (year !== null)
            await this.replacePrice('SAAS_STRIPE_PRICE_YEAR_ID', year, 'year', actor);
        const vars = {};
        if (setup !== null)
            vars.SAAS_SETUP_FEE = String(setup);
        if (typeof dto.setup_yearly === 'boolean')
            vars.SAAS_SETUP_FEE_YEARLY = dto.setup_yearly ? 'on' : 'off';
        if (Object.keys(vars).length) {
            await this.adminConfig.updateEnvVars(vars);
            this.logger.log(`Configuración inicial: ${JSON.stringify(vars)} (${actor})`);
        }
        return this.price();
    }
    async setupStripe(dto, actor) {
        const stripe = this.stripe();
        if (!this.env('SAAS_STRIPE_PRICE_ID')) {
            const month = this.checkAmount(dto.amount, 'Cuota mensual', 1);
            const year = String(dto.year ?? '').trim() ? this.checkAmount(dto.year, 'Cuota anual', 1) : null;
            const product = await stripe.products.create({ name: 'OneWay', metadata: { saas: 'licencia' } });
            const pm = await stripe.prices.create({ product: product.id, unit_amount: Math.round(month * 100), currency: 'eur', recurring: { interval: 'month' }, metadata: { saas: 'licencia' } });
            const vars = { SAAS_STRIPE_PRICE_ID: pm.id };
            if (year !== null) {
                const py = await stripe.prices.create({ product: product.id, unit_amount: Math.round(year * 100), currency: 'eur', recurring: { interval: 'year' }, metadata: { saas: 'licencia' } });
                vars.SAAS_STRIPE_PRICE_YEAR_ID = py.id;
            }
            if (String(dto.setup ?? '').trim())
                vars.SAAS_SETUP_FEE = String(this.checkAmount(dto.setup, 'Configuración inicial', 0));
            await this.adminConfig.updateEnvVars(vars);
            try {
                await stripe.products.update(product.id, { default_price: pm.id });
            }
            catch { }
            this.logger.log(`Stripe preparado: producto ${product.id} (${actor})`);
        }
        if (!this.env('SAAS_STRIPE_WEBHOOK_SECRET')) {
            const url = `${this.saas.appUrl()}/webhooks/stripe-saas`;
            const existing = await stripe.webhookEndpoints.list({ limit: 100 });
            if ((existing?.data ?? []).some((w) => w.url === url)) {
                throw new common_1.BadRequestException(`En Stripe ya hay un aviso de pagos hacia ${url}, pero aquí no está su clave de firma. Bórralo en Stripe (Desarrolladores → Webhooks) y vuelve a pulsar, o copia su clave en SAAS_STRIPE_WEBHOOK_SECRET.`);
            }
            const hook = await stripe.webhookEndpoints.create({ url, enabled_events: [...exports.SAAS_EVENTS], description: 'Licencias de OneWay' });
            if (!hook?.secret)
                throw new common_1.ServiceUnavailableException('Stripe no ha devuelto la clave de firma del aviso de pagos.');
            await this.adminConfig.updateEnvVars({ SAAS_STRIPE_WEBHOOK_SECRET: hook.secret });
            this.logger.log(`Stripe preparado: aviso de pagos ${hook.id} (${actor})`);
        }
        return this.price();
    }
    async liveSubscription(inst) {
        if (!inst.stripe_customer_id || !inst.stripe_subscription_id)
            return false;
        try {
            const sub = await this.stripe().subscriptions.retrieve(inst.stripe_subscription_id);
            return ['active', 'past_due', 'unpaid', 'trialing'].includes(sub?.status);
        }
        catch (err) {
            this.logger.warn(`suscripción de ${inst.slug}: ${err.message}`);
            return false;
        }
    }
    async setupFeeFor(inst, interval) {
        const fee = this.setupFee();
        if (!fee || (interval === 'year' && !this.setupOnYearly()))
            return 0;
        const { data } = await this.sb.from('saas_payments').select('id').eq('instance_id', inst.id).limit(1);
        return (data ?? []).length ? 0 : fee;
    }
    async offer(inst) {
        if (!this.configured() || !this.env('SAAS_STRIPE_PRICE_YEAR_ID'))
            return null;
        if (await this.liveSubscription(inst))
            return null;
        const p = await this.price();
        if (!p.configured || !p.year)
            return null;
        return {
            currency: p.currency, month: p.amount, year: p.year,
            setup_month: await this.setupFeeFor(inst, 'month'), setup_year: await this.setupFeeFor(inst, 'year'),
        };
    }
    async payUrl(inst, interval = 'month') {
        if (!this.configured())
            throw new common_1.ServiceUnavailableException('El pago en línea todavía no está disponible.');
        if (['deleted', 'deleting', 'pending_verification', 'waiting'].includes(inst.status) || !inst.email)
            throw new common_1.BadRequestException('Esta instalación no se puede contratar.');
        const stripe = this.stripe();
        const back = inst.url ?? this.saas.appUrl();
        if (await this.liveSubscription(inst)) {
            try {
                const portal = await stripe.billingPortal.sessions.create({ customer: inst.stripe_customer_id, return_url: back });
                return portal.url;
            }
            catch (err) {
                this.logger.warn(`portal de pago de ${inst.slug}: ${err.message}`);
            }
        }
        const yearId = this.env('SAAS_STRIPE_PRICE_YEAR_ID');
        const yearly = interval === 'year' && !!yearId;
        const priceId = yearly ? yearId : this.env('SAAS_STRIPE_PRICE_ID');
        const line_items = [{ price: priceId, quantity: 1 }];
        const fee = await this.setupFeeFor(inst, yearly ? 'year' : 'month');
        if (fee > 0) {
            const price = await stripe.prices.retrieve(priceId);
            line_items.push({ price_data: { currency: price.currency ?? 'eur', unit_amount: Math.round(fee * 100), product_data: { name: exports.SETUP_LABEL } }, quantity: 1 });
        }
        const params = {
            mode: 'subscription',
            line_items,
            client_reference_id: inst.id,
            metadata: { saas_instance_id: inst.id },
            subscription_data: { metadata: { saas_instance_id: inst.id } },
            ...(inst.stripe_customer_id
                ? { customer: inst.stripe_customer_id, customer_update: { name: 'auto', address: 'auto' } }
                : { customer_email: inst.email }),
            billing_address_collection: 'required',
            tax_id_collection: { enabled: true },
            success_url: `${back}/?contratado=1`,
            cancel_url: `${back}/`,
            locale: 'es',
        };
        const base = this.saas.appUrl();
        const branding = {
            display_name: exports.CHECKOUT_BRAND.name, background_color: exports.CHECKOUT_BRAND.background, button_color: exports.CHECKOUT_BRAND.button, border_style: 'rounded', font_family: 'inter',
            ...(base.startsWith('https://') ? { logo: { type: 'url', url: `${base}${exports.CHECKOUT_BRAND.logo}` }, icon: { type: 'url', url: `${base}${exports.CHECKOUT_BRAND.icon}` } } : {}),
        };
        let session;
        try {
            session = await stripe.checkout.sessions.create({ ...params, branding_settings: branding });
        }
        catch (err) {
            this.logger.warn(`aspecto de la página de pago: ${err.message}`);
            session = await stripe.checkout.sessions.create(params);
        }
        if (!session.url)
            throw new common_1.ServiceUnavailableException('Stripe no ha devuelto la dirección de pago.');
        await this.saas.log(inst.id, 'pago_iniciado', { session: session.id, interval: yearly ? 'year' : 'month', setup: fee });
        return session.url;
    }
    async cancelSubscription(inst) {
        if (!inst.stripe_subscription_id || !this.env('STRIPE_SECRET_KEY'))
            return;
        try {
            await this.stripe().subscriptions.cancel(inst.stripe_subscription_id);
            await this.saas.log(inst.id, 'suscripcion_cancelada');
        }
        catch (err) {
            this.logger.warn(`cancelar suscripción de ${inst.slug}: ${err.message}`);
        }
    }
    async handleWebhook(rawBody, signature) {
        const secret = this.env('SAAS_STRIPE_WEBHOOK_SECRET');
        if (!secret || !signature)
            throw new common_1.BadRequestException('Firma no válida');
        let event;
        try {
            event = this.stripe().webhooks.constructEvent(rawBody, signature, secret);
        }
        catch {
            throw new common_1.BadRequestException('Firma no válida');
        }
        if (!(await this.saas.isReady()))
            return { received: true };
        const obj = event.data.object;
        try {
            if (event.type === 'checkout.session.completed')
                await this.onCheckout(obj);
            else if (event.type === 'invoice.paid')
                await this.onInvoicePaid(obj);
            else if (event.type === 'invoice.payment_failed')
                await this.onPaymentFailed(obj);
            else if (event.type === 'customer.subscription.deleted')
                await this.onSubscriptionDeleted(obj);
        }
        catch (err) {
            this.logger.error(`${event.type} ${event.id}: ${err.message}`);
            throw new common_1.ServiceUnavailableException('No se ha podido procesar el evento');
        }
        return { received: true };
    }
    id(v) { return typeof v === 'string' ? v : (v?.id ?? null); }
    subscriptionOf(inv) {
        const direct = this.id(inv?.subscription) ?? this.id(inv?.parent?.subscription_details?.subscription);
        if (direct)
            return direct;
        for (const l of (inv?.lines?.data ?? [])) {
            const id = this.id(l?.subscription) ?? this.id(l?.parent?.subscription_item_details?.subscription);
            if (id)
                return id;
        }
        return null;
    }
    isFeeLine(l) {
        return l?.type === 'subscription' || l?.parent?.type === 'subscription_item_details' || !!this.id(l?.subscription) || !!this.id(l?.parent?.subscription_item_details?.subscription);
    }
    feeLine(inv) {
        const lines = (inv?.lines?.data ?? []);
        return lines.find(l => this.isFeeLine(l)) ?? lines[0] ?? null;
    }
    async instanceOf(subscriptionId, customerId) {
        if (subscriptionId) {
            const { data } = await this.sb.from('saas_instances').select('*').eq('stripe_subscription_id', subscriptionId).maybeSingle();
            if (data)
                return data;
            try {
                const sub = await this.stripe().subscriptions.retrieve(subscriptionId);
                const instId = sub?.metadata?.saas_instance_id;
                if (instId && /^[0-9a-f-]{36}$/i.test(instId)) {
                    const { data: byId } = await this.sb.from('saas_instances').select('*').eq('id', instId).maybeSingle();
                    if (byId) {
                        await this.saas.patch(instId, { stripe_subscription_id: subscriptionId, stripe_customer_id: this.id(sub.customer) });
                        return { ...byId, stripe_subscription_id: subscriptionId, stripe_customer_id: this.id(sub.customer) };
                    }
                }
            }
            catch (err) {
                this.logger.warn(`suscripción ${subscriptionId}: ${err.message}`);
            }
            return null;
        }
        if (customerId) {
            const { data } = await this.sb.from('saas_instances').select('*').eq('stripe_customer_id', customerId).maybeSingle();
            return data ?? null;
        }
        return null;
    }
    async onCheckout(session) {
        if (session.mode !== 'subscription')
            return;
        const instId = session.metadata?.saas_instance_id ?? session.client_reference_id;
        if (!instId || !/^[0-9a-f-]{36}$/i.test(instId))
            return;
        const { data } = await this.sb.from('saas_instances').select('id').eq('id', instId).maybeSingle();
        if (!data)
            return;
        await this.saas.patch(instId, { stripe_customer_id: this.id(session.customer), stripe_subscription_id: this.id(session.subscription) });
        await this.saas.log(instId, 'contratada', { session: session.id });
    }
    async onInvoicePaid(inv) {
        const subId = this.subscriptionOf(inv);
        if (!subId)
            return;
        const inst = await this.instanceOf(subId, null);
        if (!inst || ['deleted', 'deleting'].includes(inst.status))
            return;
        const amount = +(Number(inv.amount_paid ?? 0) / 100).toFixed(2);
        const currency = String(inv.currency ?? 'eur').toUpperCase();
        const { data: prior } = await this.sb.from('saas_payments').select('id, invoice_id').eq('stripe_invoice_id', inv.id).maybeSingle();
        let paymentId = prior?.id;
        const alreadyInvoiced = !!prior?.invoice_id;
        let periodEnd = Number(this.feeLine(inv)?.period?.end ?? 0);
        try {
            const sub = await this.stripe().subscriptions.retrieve(subId);
            periodEnd = Number(sub?.items?.data?.[0]?.current_period_end ?? sub?.current_period_end ?? periodEnd);
        }
        catch { }
        if (!periodEnd)
            periodEnd = Math.floor(Date.now() / 1000) + 31 * 86400;
        const validUntil = new Date(periodEnd * 1000 + MARGIN_DAYS * saas_util_1.DAY);
        if (!paymentId) {
            const { data, error } = await this.sb.from('saas_payments').insert({ instance_id: inst.id, stripe_invoice_id: inv.id, amount, currency, period_end: new Date(periodEnd * 1000).toISOString() }).select('id').single();
            if (error) {
                if (error.code === '23505')
                    return;
                throw new Error(error.message);
            }
            paymentId = data.id;
        }
        const wasPaying = inst.status === 'active';
        const active = await this.saas.activate(inst.id, validUntil, 'stripe', { stripe_invoice: inv.id, amount, currency });
        let invoiceNumber = '';
        if (amount > 0 && !alreadyInvoiced) {
            try {
                const invoice = await this.bill(active, inv, amount, currency, periodEnd);
                invoiceNumber = invoice.invoice_number;
                await this.sb.from('saas_payments').update({ invoice_id: invoice.id }).eq('id', paymentId);
            }
            catch (err) {
                this.logger.error(`factura de la cuota de ${inst.slug}: ${err.message}`);
                await this.saas.log(inst.id, 'factura_fallida', { error: err.message, stripe_invoice: inv.id });
            }
        }
        if (active.email) {
            await this.notifications.sendSaasEmail({
                to: active.email, subject: wasPaying ? 'Cuota recibida: licencia renovada' : 'Pago recibido: tu licencia está activa', kicker: 'Tu licencia',
                title: wasPaying ? 'Licencia renovada' : 'Bienvenido: licencia activa',
                paragraphs: [
                    `Hemos recibido tu pago de <strong>${amount.toFixed(2)} ${currency}</strong>${invoiceNumber ? ` (factura ${invoiceNumber})` : ''}. Gracias.`,
                    `Tu instalación <strong>${active.url}</strong> está activa hasta el <strong>${(0, saas_util_1.fmtDate)(new Date(periodEnd * 1000), false)}</strong> y se renueva sola.`,
                    ...(wasPaying ? [] : ['Conservas todo lo que tenías en la prueba: ya no hay fecha de borrado.']),
                ],
                button: { label: 'Entrar en mi instalación', url: active.url ?? this.saas.appUrl() },
            });
        }
    }
    async bill(inst, inv, amount, currency, periodEnd) {
        const tenantId = inst.tenant_id;
        let clientId = inst.client_id;
        if (clientId) {
            const { data } = await this.sb.from('clients').select('id').eq('id', clientId).eq('tenant_id', tenantId).maybeSingle();
            if (!data)
                clientId = null;
        }
        if (!clientId) {
            const { data: found } = await this.sb.from('clients').select('id').eq('tenant_id', tenantId).eq('email', inst.email).maybeSingle();
            clientId = found?.id ?? null;
        }
        if (!clientId) {
            const addr = inv.customer_address ?? {};
            const taxId = inv.customer_tax_ids?.[0]?.value ?? null;
            const { data, error } = await this.sb.from('clients').insert({
                tenant_id: tenantId, name: String(inv.customer_name || inst.company || inst.name || inst.email).slice(0, 255), email: inst.email, company: inst.company,
                phone_whatsapp: inst.phone, nif_cif: taxId ? String(taxId).slice(0, 20) : null,
                address: [addr.line1, addr.line2].filter(Boolean).join(', ') || null, city: addr.city ?? null, postal_code: addr.postal_code ? String(addr.postal_code).slice(0, 10) : null,
                country: /^[A-Z]{2}$/.test(String(addr.country ?? '')) ? addr.country : 'ES', source: 'saas',
                custom_data: { saas_instance: inst.slug },
            }).select('id').single();
            if (error)
                throw new Error(`cliente: ${error.message}`);
            clientId = data.id;
        }
        if (clientId !== inst.client_id)
            await this.saas.patch(inst.id, { client_id: clientId });
        const base = +(Number(inv.total_excluding_tax ?? inv.subtotal_excluding_tax ?? inv.subtotal ?? inv.amount_paid ?? 0) / 100).toFixed(2) || amount;
        const tax = Math.max(0, +(amount - base).toFixed(2));
        const taxRate = base > 0 && tax > 0 ? +((tax / base) * 100).toFixed(2) : 0;
        const start = Number(this.feeLine(inv)?.period?.start ?? 0);
        const period = start ? `${(0, saas_util_1.fmtDate)(new Date(start * 1000), false)} – ${(0, saas_util_1.fmtDate)(new Date(periodEnd * 1000), false)}` : `hasta el ${(0, saas_util_1.fmtDate)(new Date(periodEnd * 1000), false)}`;
        const invoice = await this.invoices.create(tenantId, {
            client_id: clientId, type: 'invoice', currency, tax_rate: taxRate,
            items: this.invoiceItems(inv, base, `Licencia del programa (${inst.slug}) · ${period}`),
            notes: `Cobrado por suscripción en Stripe (${inv.number ?? inv.id}).`,
        }, { skipPaymentLink: true });
        const now = new Date().toISOString();
        const { error } = await this.sb.from('invoices').update({ status: 'paid', sent_at: now, paid_at: now }).eq('id', invoice.id);
        if (error)
            throw new Error(`factura: ${error.message}`);
        await this.saas.log(inst.id, 'factura_creada', { invoice_id: invoice.id, number: invoice.invoice_number, amount, currency }, 'stripe');
        return invoice;
    }
    invoiceItems(inv, base, feeLabel) {
        const single = [{ description: feeLabel, quantity: 1, unit_price: base }];
        const lines = (inv?.lines?.data ?? []).filter(l => Number(l?.amount ?? 0) !== 0);
        if (lines.length < 2)
            return single;
        const items = lines.map(l => ({
            description: this.isFeeLine(l) ? feeLabel : String(l.description || exports.SETUP_LABEL).replace(/^\d+\s*[×x]\s*/, '').replace(/\s*\(at .*\)$/i, '').slice(0, 200),
            quantity: 1, unit_price: +(Number(l.amount) / 100).toFixed(2),
        }));
        const sum = +items.reduce((a, i) => a + i.unit_price, 0).toFixed(2);
        return Math.abs(sum - base) < 0.01 ? items : single;
    }
    async onPaymentFailed(inv) {
        const subId = this.subscriptionOf(inv);
        if (!subId)
            return;
        const inst = await this.instanceOf(subId, null);
        if (!inst || !['trial', 'active', 'expired'].includes(inst.status))
            return;
        if (inst.status === 'trial') {
            await this.saas.log(inst.id, 'cobro_fallido', { stripe_invoice: inv.id }, 'stripe');
            return;
        }
        const suspended = await this.saas.suspend(inst.id, 'payment', 'stripe');
        if (suspended.email) {
            let url = this.saas.payLink(suspended);
            if (inv.hosted_invoice_url)
                url = inv.hosted_invoice_url;
            await this.notifications.sendSaasEmail({
                to: suspended.email, subject: 'No hemos podido cobrar tu cuota: acceso en pausa', kicker: 'Tu licencia', tone: 'warning', title: 'El cobro de la cuota ha fallado',
                paragraphs: [`No hemos podido cobrar la cuota de <strong>${suspended.url}</strong>, así que el acceso queda en pausa.`, '<strong>Tus datos se conservan.</strong> En cuanto se complete el pago, el acceso vuelve solo, sin que tengas que hacer nada más.'],
                button: { label: 'Completar el pago', url },
            });
        }
    }
    async onSubscriptionDeleted(sub) {
        const inst = await this.instanceOf(this.id(sub), null);
        if (!inst)
            return;
        await this.saas.patch(inst.id, { stripe_subscription_id: null });
        await this.saas.log(inst.id, 'suscripcion_terminada', {}, 'stripe');
        if (inst.status === 'active') {
            const suspended = await this.saas.suspend(inst.id, 'payment', 'stripe');
            if (suspended.email) {
                await this.notifications.sendSaasEmail({
                    to: suspended.email, subject: 'Tu suscripción ha terminado: acceso en pausa', kicker: 'Tu licencia', tone: 'warning', title: 'Suscripción terminada',
                    paragraphs: [`La suscripción de <strong>${suspended.url}</strong> ha terminado y el acceso queda en pausa.`, '<strong>Tus datos se conservan.</strong> Si quieres seguir, vuelve a contratar con el botón y se reactiva al momento.'],
                    button: { label: 'Volver a contratar', url: this.saas.payLink(suspended) },
                });
            }
        }
    }
};
exports.SaasBillingService = SaasBillingService;
exports.SaasBillingService = SaasBillingService = SaasBillingService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient,
        saas_service_1.SaasService,
        invoices_service_1.InvoicesService,
        notifications_service_1.NotificationsService,
        admin_config_service_1.AdminConfigService])
], SaasBillingService);
//# sourceMappingURL=saas-billing.service.js.map