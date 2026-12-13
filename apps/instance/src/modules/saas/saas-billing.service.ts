import { Injectable, Inject, Logger, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import Stripe from 'stripe';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { InvoicesService } from '../invoices/invoices.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AdminConfigService } from '../admin-config/admin-config.service';
import { SaasService } from './saas.service';
import { DAY, SaasInstance, fmtDate } from './saas.util';
import { PRODUCT, SaasProduct, SaasPlan, productOf, planOf, planName, penv, envName, defaultUsers, extraUsers, validUsers } from './saas.products';

/** Días de margen sobre el fin del periodo cobrado, por si la renovación tarda en llegar. */
const MARGIN_DAYS = 2;
/** Nombre de la línea del cargo único de alta, en Stripe y en la factura. */
export const SETUP_LABEL = 'Configuración inicial';
/** Marca de los precios de usuario adicional en Stripe: así se reconoce su línea en una suscripción. */
export const EXTRA_TAG = 'usuario_extra';
/** Aspecto de la página de pago de las licencias: el de OneWay, no el de la cuenta de Stripe. */
export const CHECKOUT_BRAND = PRODUCT.oneway.brand;
/** Los avisos de Stripe que atiende handleWebhook. */
export const SAAS_EVENTS = ['checkout.session.completed', 'invoice.paid', 'invoice.payment_failed', 'customer.subscription.deleted'] as const;

/**
 * Cobro recurrente de las licencias con el Stripe del proveedor (el mismo STRIPE_SECRET_KEY de esta
 * instalación), por un punto de entrada propio: /webhooks/stripe-saas, con su secreto de firma.
 * Cuota cobrada → licencia renovada + cliente y factura aquí. Impago → suspensión (nunca borrado).
 */
@Injectable()
export class SaasBillingService {
  private readonly logger = new Logger(SaasBillingService.name);
  private client: { key: string; stripe: Stripe } | null = null;

  constructor(
    @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient,
    private readonly saas: SaasService,
    private readonly invoices: InvoicesService,
    private readonly notifications: NotificationsService,
    private readonly adminConfig: AdminConfigService,
  ) {}

  private env(k: string): string { return String(process.env[k] ?? '').trim(); }
  configured(p: SaasProduct = 'oneway', plan: SaasPlan = 'base'): boolean { return !!this.env('STRIPE_SECRET_KEY') && !!penv(p, 'STRIPE_PRICE_ID', plan); }
  private planOf(inst: Pick<SaasInstance, 'product' | 'plan'>): SaasPlan { return planOf(productOf(inst?.product), inst?.plan); }
  private productOf(inst: Pick<SaasInstance, 'product'>): SaasProduct { return productOf(inst?.product); }
  private stripe(): Stripe {
    const key = this.env('STRIPE_SECRET_KEY');
    if (!key) throw new ServiceUnavailableException('Stripe no está configurado.');
    if (!this.client || this.client.key !== key) this.client = { key, stripe: new Stripe(key) };
    return this.client.stripe;
  }

  // ── Precios ─────────────────────────────────────────────────
  private setupFee(p: SaasProduct = 'oneway', plan: SaasPlan = 'base'): number { const n = Number(penv(p, 'SETUP_FEE', plan).replace(',', '.')); return Number.isFinite(n) && n > 0 ? +n.toFixed(2) : 0; }
  private setupOnYearly(p: SaasProduct = 'oneway', plan: SaasPlan = 'base'): boolean { return penv(p, 'SETUP_FEE_YEARLY', plan) === 'on'; }

  /** Lo que se cobra a quien contrata ahora: cuota mensual, cuota anual (si la hay) y configuración inicial. */
  async price(prod: SaasProduct = 'oneway', plan: SaasPlan = 'base') {
    const id = penv(prod, 'STRIPE_PRICE_ID', plan);
    if (!id || !this.env('STRIPE_SECRET_KEY')) return { configured: false as const, can_setup: !!this.env('STRIPE_SECRET_KEY'), webhook: !!this.env('SAAS_STRIPE_WEBHOOK_SECRET') };
    const stripe = this.stripe();
    const p: any = await stripe.prices.retrieve(id, { expand: ['product'] });
    let year: number | null = null;
    const yearId = penv(prod, 'STRIPE_PRICE_YEAR_ID', plan);
    if (yearId) {
      try { const y: any = await stripe.prices.retrieve(yearId); if (y?.active !== false) year = Number(y.unit_amount ?? 0) / 100; }
      catch (err: any) { this.logger.warn(`precio anual ${yearId}: ${err.message}`); }
    }
    let extra: number | null = null;
    const extraId = penv(prod, 'EXTRA_PRICE_ID', plan);
    if (extraId) {
      try { const e: any = await stripe.prices.retrieve(extraId); if (e?.active !== false) extra = Number(e.unit_amount ?? 0) / 100; }
      catch (err: any) { this.logger.warn(`precio de usuario adicional ${extraId}: ${err.message}`); }
    }
    return {
      plan, included_users: defaultUsers(prod, plan), extra,
      configured: true as const, amount: Number(p.unit_amount ?? 0) / 100, currency: String(p.currency ?? 'eur').toUpperCase(),
      interval: p.recurring?.interval ?? 'month', product: p.product?.name ?? '',
      year, setup: this.setupFee(prod, plan), setup_yearly: this.setupOnYearly(prod, plan), webhook: !!this.env('SAAS_STRIPE_WEBHOOK_SECRET'),
    };
  }

  private checkAmount(v: unknown, what: string, min: number): number {
    const n = Number(String(v ?? '').replace(',', '.'));
    if (!Number.isFinite(n) || n < min || n > 100000) throw new BadRequestException(`${what}: escribe un importe entre ${min} y 100.000.`);
    return +n.toFixed(2);
  }

  /**
   * Sustituye un precio recurrente. En Stripe un precio no se edita: se crea otro en el mismo producto.
   * Quien ya está suscrito sigue pagando lo que contrató.
   */
  private async replacePrice(prod: SaasProduct, plan: SaasPlan, key: 'STRIPE_PRICE_ID' | 'STRIPE_PRICE_YEAR_ID', amount: number, interval: 'month' | 'year', actor: string) {
    const stripe = this.stripe();
    const cents = Math.round(amount * 100);
    const envKey = envName(prod, key, plan);
    const currentId = this.env(envKey);
    const base: any = await stripe.prices.retrieve(currentId || penv(prod, 'STRIPE_PRICE_ID', plan));
    if (currentId && Number(base.unit_amount) === cents && base.active !== false) return;
    const product = this.id(base.product);
    if (!product) throw new ServiceUnavailableException('No se ha encontrado el producto en Stripe.');
    const created = await stripe.prices.create({ product, unit_amount: cents, currency: base.currency, recurring: { interval }, metadata: { saas: 'licencia' } } as any);
    await this.adminConfig.updateEnvVars({ [envKey]: created.id });
    try {
      if (interval === 'month') await stripe.products.update(product, { default_price: created.id });
      if (currentId) await stripe.prices.update(currentId, { active: false }); // deja de ofrecerse; las suscripciones que lo usan siguen igual
    } catch (err: any) { this.logger.warn(`precio anterior ${currentId}: ${err.message}`); }
    this.logger.log(`Precio ${interval === 'year' ? 'anual' : 'mensual'} de ${planName(prod, plan)}: ${amount} ${String(base.currency).toUpperCase()} (${actor})`);
  }

  /**
   * Precio del usuario adicional de un plan (al mes; al año se cobra doce veces eso). Crea su producto en Stripe
   * la primera vez. Quien ya lo paga sigue con el precio que contrató.
   */
  private async setExtra(prod: SaasProduct, plan: SaasPlan, amount: number, actor: string) {
    const stripe = this.stripe();
    const cents = Math.round(amount * 100);
    const curId = penv(prod, 'EXTRA_PRICE_ID', plan), curYearId = penv(prod, 'EXTRA_PRICE_YEAR_ID', plan);
    let product: string | null = null;
    if (curId) {
      try {
        const cur: any = await stripe.prices.retrieve(curId);
        product = this.id(cur.product);
        if (Number(cur.unit_amount) === cents && cur.active !== false && curYearId) return;
      } catch (err: any) { this.logger.warn(`precio de usuario adicional ${curId}: ${err.message}`); }
    }
    if (!product) product = (await stripe.products.create({ name: `${planName(prod, plan)} · usuario adicional`, metadata: { saas: EXTRA_TAG, saas_product: prod, saas_plan: plan } } as any)).id;
    const meta = { saas: EXTRA_TAG, saas_plan: plan };
    const pm = await stripe.prices.create({ product, unit_amount: cents, currency: 'eur', recurring: { interval: 'month' }, metadata: meta } as any);
    const py = await stripe.prices.create({ product, unit_amount: cents * 12, currency: 'eur', recurring: { interval: 'year' }, metadata: meta } as any);
    await this.adminConfig.updateEnvVars({ [envName(prod, 'EXTRA_PRICE_ID', plan)]: pm.id, [envName(prod, 'EXTRA_PRICE_YEAR_ID', plan)]: py.id });
    for (const old of [curId, curYearId]) {
      if (!old) continue;
      try { await stripe.prices.update(old, { active: false }); } catch (err: any) { this.logger.warn(`precio anterior ${old}: ${err.message}`); }
    }
    this.logger.log(`Usuario adicional de ${planName(prod, plan)}: ${amount} EUR al mes (${actor})`);
  }

  /** Cambia lo que venga: cuota mensual, cuota anual, configuración inicial y si esta se cobra también en el pago anual. */
  async setPrices(dto: { amount?: unknown; year?: unknown; setup?: unknown; setup_yearly?: unknown; extra?: unknown }, actor: string, prod: SaasProduct = 'oneway', plan: SaasPlan = 'base') {
    if (!penv(prod, 'STRIPE_PRICE_ID', plan)) throw new ServiceUnavailableException('El cobro con Stripe todavía no está configurado.');
    const has = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== '';
    const month = has(dto.amount) ? this.checkAmount(dto.amount, 'Cuota mensual', 1) : null;
    const year = has(dto.year) ? this.checkAmount(dto.year, 'Cuota anual', 1) : null;
    const setup = has(dto.setup) ? this.checkAmount(dto.setup, 'Configuración inicial', 0) : null;
    if (month !== null) await this.replacePrice(prod, plan, 'STRIPE_PRICE_ID', month, 'month', actor);
    if (year !== null) await this.replacePrice(prod, plan, 'STRIPE_PRICE_YEAR_ID', year, 'year', actor);
    if (PRODUCT[prod].users && has(dto.extra)) await this.setExtra(prod, plan, this.checkAmount(dto.extra, 'Usuario adicional', 1), actor);
    const vars: Record<string, string> = {};
    if (setup !== null) vars[envName(prod, 'SETUP_FEE', plan)] = String(setup);
    if (typeof dto.setup_yearly === 'boolean') vars[envName(prod, 'SETUP_FEE_YEARLY', plan)] = dto.setup_yearly ? 'on' : 'off';
    if (Object.keys(vars).length) { await this.adminConfig.updateEnvVars(vars); this.logger.log(`Configuración inicial: ${JSON.stringify(vars)} (${actor})`); }
    return this.price(prod, plan);
  }

  /**
   * Deja Stripe listo con un clic: producto, cuota mensual y anual, y el aviso de pagos hacia esta
   * instalación. Solo crea lo que falta; no toca nada que ya exista.
   */
  async setupStripe(dto: { amount?: unknown; year?: unknown; setup?: unknown; extra?: unknown }, actor: string, prod: SaasProduct = 'oneway', plan: SaasPlan = 'base') {
    const stripe = this.stripe();
    if (!penv(prod, 'STRIPE_PRICE_ID', plan)) {
      const month = this.checkAmount(dto.amount, 'Cuota mensual', 1);
      const year = String(dto.year ?? '').trim() ? this.checkAmount(dto.year, 'Cuota anual', 1) : null;
      const product = await stripe.products.create({ name: planName(prod, plan), metadata: { saas: 'licencia', saas_product: prod, saas_plan: plan } } as any);
      const pm = await stripe.prices.create({ product: product.id, unit_amount: Math.round(month * 100), currency: 'eur', recurring: { interval: 'month' }, metadata: { saas: 'licencia' } } as any);
      const vars: Record<string, string> = { [envName(prod, 'STRIPE_PRICE_ID', plan)]: pm.id };
      if (year !== null) {
        const py = await stripe.prices.create({ product: product.id, unit_amount: Math.round(year * 100), currency: 'eur', recurring: { interval: 'year' }, metadata: { saas: 'licencia' } } as any);
        vars[envName(prod, 'STRIPE_PRICE_YEAR_ID', plan)] = py.id;
      }
      if (String(dto.setup ?? '').trim()) vars[envName(prod, 'SETUP_FEE', plan)] = String(this.checkAmount(dto.setup, 'Configuración inicial', 0));
      await this.adminConfig.updateEnvVars(vars);
      try { await stripe.products.update(product.id, { default_price: pm.id }); } catch { /* no es imprescindible */ }
      this.logger.log(`Stripe preparado: producto ${product.id} (${actor})`);
    }
    if (PRODUCT[prod].users && String(dto.extra ?? '').trim() && !penv(prod, 'EXTRA_PRICE_ID', plan)) await this.setExtra(prod, plan, this.checkAmount(dto.extra, 'Usuario adicional', 1), actor);
    if (!this.env('SAAS_STRIPE_WEBHOOK_SECRET')) {
      const url = `${this.saas.appUrl()}/webhooks/stripe-saas`;
      const existing: any = await stripe.webhookEndpoints.list({ limit: 100 });
      if ((existing?.data ?? []).some((w: any) => w.url === url)) {
        throw new BadRequestException(`En Stripe ya hay un aviso de pagos hacia ${url}, pero aquí no está su clave de firma. Bórralo en Stripe (Desarrolladores → Webhooks) y vuelve a pulsar, o copia su clave en SAAS_STRIPE_WEBHOOK_SECRET.`);
      }
      const hook: any = await stripe.webhookEndpoints.create({ url, enabled_events: [...SAAS_EVENTS], description: 'Licencias de clientes (OneWay y Wayp)' } as any);
      if (!hook?.secret) throw new ServiceUnavailableException('Stripe no ha devuelto la clave de firma del aviso de pagos.');
      await this.adminConfig.updateEnvVars({ SAAS_STRIPE_WEBHOOK_SECRET: hook.secret });
      this.logger.log(`Stripe preparado: aviso de pagos ${hook.id} (${actor})`);
    }
    return this.price(prod, plan);
  }

  // ── Enlace de pago ──────────────────────────────────────────
  /** ¿Tiene ya una suscripción en vigor? Entonces «contratar» es ponerse al día o cambiar la tarjeta. */
  private async liveSubscription(inst: SaasInstance): Promise<boolean> {
    if (!inst.stripe_customer_id || !inst.stripe_subscription_id) return false;
    try {
      const sub: any = await this.stripe().subscriptions.retrieve(inst.stripe_subscription_id);
      return ['active', 'past_due', 'unpaid', 'trialing'].includes(sub?.status);
    } catch (err: any) { this.logger.warn(`suscripción de ${inst.slug}: ${err.message}`); return false; }
  }

  /** La configuración inicial se cobra una sola vez: en la primera contratación y, salvo que se indique, no en el pago anual. */
  private async setupFeeFor(inst: SaasInstance, interval: 'month' | 'year'): Promise<number> {
    const prod = this.productOf(inst), plan = this.planOf(inst);
    const fee = this.setupFee(prod, plan);
    if (!fee || (interval === 'year' && !this.setupOnYearly(prod, plan))) return 0;
    const { data } = await this.sb.from('saas_payments').select('id').eq('instance_id', inst.id).limit(1);
    return (data ?? []).length ? 0 : fee;
  }

  /**
   * Lo que se le enseña a quien va a contratar para que elija entre pago mensual y anual.
   * Devuelve null cuando no hay nada que elegir (sin cuota anual, o ya es cliente de pago).
   */
  async offer(inst: SaasInstance) {
    const prod = this.productOf(inst), plan = this.planOf(inst);
    if (!this.configured(prod, plan) || !penv(prod, 'STRIPE_PRICE_YEAR_ID', plan)) return null;
    if (await this.liveSubscription(inst)) return null;
    const p = await this.price(prod, plan);
    if (!p.configured || !p.year) return null;
    // Los usuarios de más que tenga puestos van dentro de la cuota que se le enseña.
    const seats = p.extra ? extraUsers(prod, plan, inst.max_users) * p.extra : 0;
    return {
      currency: p.currency, month: +(p.amount + seats).toFixed(2), year: +(p.year + seats * 12).toFixed(2),
      setup_month: await this.setupFeeFor(inst, 'month'), setup_year: await this.setupFeeFor(inst, 'year'),
    };
  }

  /** Dirección para contratar (o, si ya es cliente de pago, para actualizar su tarjeta). */
  async payUrl(inst: SaasInstance, interval: 'month' | 'year' = 'month'): Promise<string> {
    const prod = this.productOf(inst), plan = this.planOf(inst), brand = PRODUCT[prod].brand;
    if (!this.configured(prod, plan)) throw new ServiceUnavailableException('El pago en línea todavía no está disponible.');
    if (['deleted', 'deleting', 'pending_verification', 'waiting'].includes(inst.status) || !inst.email) throw new BadRequestException('Esta instalación no se puede contratar.');
    const stripe = this.stripe();
    const back = inst.url ?? this.saas.appUrl();

    if (await this.liveSubscription(inst)) {
      try {
        const portal = await stripe.billingPortal.sessions.create({ customer: inst.stripe_customer_id!, return_url: back });
        return portal.url;
      } catch (err: any) { this.logger.warn(`portal de pago de ${inst.slug}: ${err.message}`); }
    }

    const yearId = penv(prod, 'STRIPE_PRICE_YEAR_ID', plan);
    const yearly = interval === 'year' && !!yearId;
    const priceId = yearly ? yearId : penv(prod, 'STRIPE_PRICE_ID', plan);
    const line_items: any[] = [{ price: priceId, quantity: 1 }];
    // Usuarios de más sobre los que incluye el plan: una línea aparte, que se cobra con cada cuota.
    const seats = extraUsers(prod, plan, inst.max_users);
    const seatPrice = penv(prod, yearly ? 'EXTRA_PRICE_YEAR_ID' : 'EXTRA_PRICE_ID', plan);
    if (seats > 0 && seatPrice) line_items.push({ price: seatPrice, quantity: seats });
    const fee = await this.setupFeeFor(inst, yearly ? 'year' : 'month');
    if (fee > 0) {
      const price: any = await stripe.prices.retrieve(priceId);
      // Un solo cobro: Stripe lo suma a la primera factura de la suscripción.
      line_items.push({ price_data: { currency: price.currency ?? 'eur', unit_amount: Math.round(fee * 100), product_data: { name: SETUP_LABEL } }, quantity: 1 });
    }

    const params: any = {
      mode: 'subscription',
      line_items,
      client_reference_id: inst.id,
      metadata: { saas_instance_id: inst.id, saas_product: prod, saas_plan: plan },
      subscription_data: { metadata: { saas_instance_id: inst.id, saas_product: prod, saas_plan: plan } },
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
      display_name: brand.name, background_color: brand.background, button_color: brand.button, border_style: 'rounded', font_family: 'inter',
      // Stripe descarga las imágenes: solo se le dan si esta instalación tiene dirección pública segura y el producto tiene las suyas.
      ...(base.startsWith('https://') && brand.logo ? { logo: { type: 'url', url: `${base}${brand.logo}` } } : {}),
      ...(base.startsWith('https://') && brand.icon ? { icon: { type: 'url', url: `${base}${brand.icon}` } } : {}),
    };
    let session: any;
    try { session = await stripe.checkout.sessions.create({ ...params, branding_settings: branding }); }
    catch (err: any) {
      // El aspecto nunca impide cobrar: si Stripe no lo acepta, se abre con el de la cuenta.
      this.logger.warn(`aspecto de la página de pago: ${err.message}`);
      session = await stripe.checkout.sessions.create(params);
    }
    if (!session.url) throw new ServiceUnavailableException('Stripe no ha devuelto la dirección de pago.');
    await this.saas.log(inst.id, 'pago_iniciado', { session: session.id, interval: yearly ? 'year' : 'month', setup: fee, plan, extra_users: seatPrice ? seats : 0 });
    return session.url;
  }

  /**
   * Deja la suscripción de Stripe como dice la instalación: tantos usuarios adicionales como tenga de más y,
   * si ha cambiado de plan, la cuota del plan nuevo. Sin suscripción en vigor no hace nada: se cobrará al contratar.
   * El cambio se reparte en proporción a los días y va en la siguiente factura.
   */
  async syncSubscription(inst: SaasInstance, opts: { planChanged?: boolean } = {}): Promise<{ billing: 'none' | 'same' | 'updated' | 'no_price'; extra_users: number }> {
    const prod = this.productOf(inst), plan = this.planOf(inst);
    const seats = extraUsers(prod, plan, inst.max_users);
    if (!inst.stripe_subscription_id || !this.env('STRIPE_SECRET_KEY')) return { billing: 'none', extra_users: seats };
    const stripe = this.stripe();
    const sub: any = await stripe.subscriptions.retrieve(inst.stripe_subscription_id, { expand: ['items.data.price'] } as any);
    if (!['active', 'past_due', 'unpaid', 'trialing'].includes(sub?.status)) return { billing: 'none', extra_users: seats };
    const all = (sub.items?.data ?? []) as any[];
    const isExtra = (it: any) => it?.price?.metadata?.saas === EXTRA_TAG;
    const main = all.find(it => !isExtra(it)), extra = all.find(isExtra);
    const yearly = main?.price?.recurring?.interval === 'year';
    const seatPrice = penv(prod, yearly ? 'EXTRA_PRICE_YEAR_ID' : 'EXTRA_PRICE_ID', plan);
    const items: any[] = [];
    if (opts.planChanged && main) {
      const want = penv(prod, yearly ? 'STRIPE_PRICE_YEAR_ID' : 'STRIPE_PRICE_ID', plan);
      if (!want) throw new BadRequestException(`El plan ${planName(prod, plan)} no tiene cuota ${yearly ? 'anual' : 'mensual'} en Stripe y este cliente paga ${yearly ? 'al año' : 'al mes'}. Ponla antes en «Precios».`);
      if (main.price?.id !== want) items.push({ id: main.id, price: want });
    }
    if (seats > 0 && !seatPrice && !extra) return items.length ? this.applySub(inst, items, seats, 'no_price') : { billing: 'no_price', extra_users: seats };
    if (seats > 0 && extra) {
      // Conserva el precio que contrató, salvo que cambie de plan.
      const price = opts.planChanged && seatPrice && extra.price?.id !== seatPrice ? { price: seatPrice } : {};
      if (Number(extra.quantity) !== seats || 'price' in price) items.push({ id: extra.id, quantity: seats, ...price });
    } else if (seats > 0) items.push({ price: seatPrice, quantity: seats });
    else if (extra) items.push({ id: extra.id, deleted: true });
    if (!items.length) return { billing: 'same', extra_users: seats };
    return this.applySub(inst, items, seats, 'updated');
  }
  private async applySub(inst: SaasInstance, items: any[], seats: number, result: 'updated' | 'no_price') {
    await this.stripe().subscriptions.update(inst.stripe_subscription_id!, { items, proration_behavior: 'create_prorations', metadata: { saas_plan: this.planOf(inst) } } as any);
    await this.saas.log(inst.id, 'suscripcion_ajustada', { plan: this.planOf(inst), extra_users: seats });
    return { billing: result, extra_users: seats };
  }

  /** Cambia el tope de usuarios: primero la cuota en Stripe (si falla, no se toca nada) y después la licencia. */
  async changeUsers(id: string, value: unknown, actor: string) {
    const inst = await this.saas.get(id);
    const users = validUsers(value);
    if (!users) throw new BadRequestException('El número de usuarios tiene que estar entre 1 y 500.');
    if (!PRODUCT[this.productOf(inst)].users || ['deleted', 'deleting'].includes(inst.status) || users === inst.max_users) return { ...(await this.saas.setUsers(id, users, actor)), billing: 'same' as const };
    const r = await this.syncSubscription({ ...inst, max_users: users }).catch(err => { throw new ServiceUnavailableException(`No se ha podido cambiar la cuota en Stripe, así que no se ha cambiado nada: ${err.message}`); });
    return { ...(await this.saas.setUsers(id, users, actor)), ...r };
  }

  /** Cambia de plan: primero la cuota en Stripe (si falla, no se toca nada) y después la licencia. */
  async changePlan(id: string, value: unknown, actor: string) {
    const inst = await this.saas.get(id);
    const prod = this.productOf(inst);
    const plan = planOf(prod, value);
    if (!PRODUCT[prod].plans || !PRODUCT[prod].plans!.some(d => d.key === value) || plan === this.planOf(inst) || !(await this.saas.plansReady()) || ['deleted', 'deleting'].includes(inst.status)) {
      return { ...(await this.saas.setPlan(id, value, actor)), billing: 'same' as const };
    }
    const next = { ...inst, plan, max_users: this.saas.usersAfterPlan(inst, plan) };
    const r = await this.syncSubscription(next, { planChanged: true }).catch(err => { throw err instanceof BadRequestException ? err : new ServiceUnavailableException(`No se ha podido cambiar la cuota en Stripe, así que no se ha cambiado nada: ${err.message}`); });
    return { ...(await this.saas.setPlan(id, plan, actor)), ...r };
  }

  async cancelSubscription(inst: SaasInstance) {
    if (!inst.stripe_subscription_id || !this.env('STRIPE_SECRET_KEY')) return;
    try { await this.stripe().subscriptions.cancel(inst.stripe_subscription_id); await this.saas.log(inst.id, 'suscripcion_cancelada'); }
    catch (err: any) { this.logger.warn(`cancelar suscripción de ${inst.slug}: ${err.message}`); }
  }

  // ── Eventos de Stripe ───────────────────────────────────────
  async handleWebhook(rawBody: Buffer, signature: string): Promise<{ received: true }> {
    const secret = this.env('SAAS_STRIPE_WEBHOOK_SECRET');
    if (!secret || !signature) throw new BadRequestException('Firma no válida');
    let event: Stripe.Event;
    try { event = this.stripe().webhooks.constructEvent(rawBody, signature, secret); }
    catch { throw new BadRequestException('Firma no válida'); }
    if (!(await this.saas.isReady())) return { received: true };

    const obj: any = event.data.object;
    try {
      if (event.type === 'checkout.session.completed') await this.onCheckout(obj);
      else if (event.type === 'invoice.paid') await this.onInvoicePaid(obj);
      else if (event.type === 'invoice.payment_failed') await this.onPaymentFailed(obj);
      else if (event.type === 'customer.subscription.deleted') await this.onSubscriptionDeleted(obj);
    } catch (err: any) {
      // Se responde con error para que Stripe lo reintente: los pasos son repetibles.
      this.logger.error(`${event.type} ${event.id}: ${err.message}`);
      throw new ServiceUnavailableException('No se ha podido procesar el evento');
    }
    return { received: true };
  }

  private id(v: any): string | null { return typeof v === 'string' ? v : (v?.id ?? null); }
  /** La suscripción de una factura de Stripe, en la forma antigua y en la nueva de su API. */
  private subscriptionOf(inv: any): string | null {
    const direct = this.id(inv?.subscription) ?? this.id(inv?.parent?.subscription_details?.subscription);
    if (direct) return direct;
    for (const l of (inv?.lines?.data ?? []) as any[]) {
      const id = this.id(l?.subscription) ?? this.id(l?.parent?.subscription_item_details?.subscription);
      if (id) return id;
    }
    return null;
  }
  /** ¿Es la línea de la cuota (y no un cargo único como la configuración inicial)? */
  private isFeeLine(l: any): boolean {
    return l?.type === 'subscription' || l?.parent?.type === 'subscription_item_details' || !!this.id(l?.subscription) || !!this.id(l?.parent?.subscription_item_details?.subscription);
  }
  /** La línea de la cuota: su periodo es el que cuenta (un cargo único puede venir delante). */
  private feeLine(inv: any): any {
    const lines = (inv?.lines?.data ?? []) as any[];
    return lines.find(l => this.isFeeLine(l)) ?? lines[0] ?? null;
  }

  /** Nunca se identifica la instalación por datos del propio evento que pueda traer otro producto: se va a la suscripción. */
  private async instanceOf(subscriptionId: string | null, customerId: string | null): Promise<SaasInstance | null> {
    if (subscriptionId) {
      const { data } = await this.sb.from('saas_instances').select('*').eq('stripe_subscription_id', subscriptionId).maybeSingle();
      if (data) return data as SaasInstance;
      try {
        const sub: any = await this.stripe().subscriptions.retrieve(subscriptionId);
        const instId = sub?.metadata?.saas_instance_id;
        if (instId && /^[0-9a-f-]{36}$/i.test(instId)) {
          const { data: byId } = await this.sb.from('saas_instances').select('*').eq('id', instId).maybeSingle();
          if (byId) {
            await this.saas.patch(instId, { stripe_subscription_id: subscriptionId, stripe_customer_id: this.id(sub.customer) });
            return { ...(byId as SaasInstance), stripe_subscription_id: subscriptionId, stripe_customer_id: this.id(sub.customer) };
          }
        }
      } catch (err: any) { this.logger.warn(`suscripción ${subscriptionId}: ${err.message}`); }
      return null; // suscripción de otro producto
    }
    if (customerId) {
      const { data } = await this.sb.from('saas_instances').select('*').eq('stripe_customer_id', customerId).maybeSingle();
      return (data as SaasInstance) ?? null;
    }
    return null;
  }

  private async onCheckout(session: any) {
    if (session.mode !== 'subscription') return;
    const instId = session.metadata?.saas_instance_id ?? session.client_reference_id;
    if (!instId || !/^[0-9a-f-]{36}$/i.test(instId)) return;
    const { data } = await this.sb.from('saas_instances').select('id').eq('id', instId).maybeSingle();
    if (!data) return;
    await this.saas.patch(instId, { stripe_customer_id: this.id(session.customer), stripe_subscription_id: this.id(session.subscription) });
    await this.saas.log(instId, 'contratada', { session: session.id });
  }

  private async onInvoicePaid(inv: any) {
    const subId = this.subscriptionOf(inv);
    if (!subId) return; // cobro que no es de una suscripción: no es nuestro
    const inst = await this.instanceOf(subId, null);
    if (!inst || ['deleted', 'deleting'].includes(inst.status)) return;

    // Un mismo cobro solo se procesa una vez.
    const amount = +(Number(inv.amount_paid ?? 0) / 100).toFixed(2);
    const currency = String(inv.currency ?? 'eur').toUpperCase();
    const { data: prior } = await this.sb.from('saas_payments').select('id, invoice_id').eq('stripe_invoice_id', inv.id).maybeSingle();
    let paymentId = (prior as any)?.id as string | undefined;
    const alreadyInvoiced = !!(prior as any)?.invoice_id;

    let periodEnd = Number(this.feeLine(inv)?.period?.end ?? 0);
    try {
      const sub: any = await this.stripe().subscriptions.retrieve(subId);
      periodEnd = Number(sub?.items?.data?.[0]?.current_period_end ?? sub?.current_period_end ?? periodEnd);
    } catch { /* se usa el periodo de la factura */ }
    if (!periodEnd) periodEnd = Math.floor(Date.now() / 1000) + 31 * 86400;
    const validUntil = new Date(periodEnd * 1000 + MARGIN_DAYS * DAY);

    if (!paymentId) {
      const { data, error } = await this.sb.from('saas_payments').insert({ instance_id: inst.id, stripe_invoice_id: inv.id, amount, currency, period_end: new Date(periodEnd * 1000).toISOString() }).select('id').single();
      if (error) { if (error.code === '23505') return; throw new Error(error.message); }
      paymentId = (data as any).id;
    }

    const wasPaying = inst.status === 'active';
    const active = await this.saas.activate(inst.id, validUntil, 'stripe', { stripe_invoice: inv.id, amount, currency });

    let invoiceNumber = '';
    if (amount > 0 && !alreadyInvoiced) {
      try {
        const invoice = await this.bill(active, inv, amount, currency, periodEnd);
        invoiceNumber = invoice.invoice_number;
        await this.sb.from('saas_payments').update({ invoice_id: invoice.id }).eq('id', paymentId);
      } catch (err: any) {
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
          `Tu instalación <strong>${active.url}</strong> está activa hasta el <strong>${fmtDate(new Date(periodEnd * 1000), false)}</strong> y se renueva sola.`,
          ...(wasPaying ? [] : ['Conservas todo lo que tenías en la prueba: ya no hay fecha de borrado.']),
        ],
        button: { label: 'Entrar en mi instalación', url: active.url ?? this.saas.appUrl() },
      });
    }
  }

  /** Cliente (si no existe) y factura pagada en esta instalación por la cuota cobrada. */
  private async bill(inst: SaasInstance, inv: any, amount: number, currency: string, periodEnd: number) {
    const tenantId = inst.tenant_id;
    let clientId = inst.client_id;
    if (clientId) {
      const { data } = await this.sb.from('clients').select('id').eq('id', clientId).eq('tenant_id', tenantId).maybeSingle();
      if (!data) clientId = null;
    }
    if (!clientId) {
      const { data: found } = await this.sb.from('clients').select('id').eq('tenant_id', tenantId).eq('email', inst.email!).maybeSingle();
      clientId = (found as any)?.id ?? null;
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
      if (error) throw new Error(`cliente: ${error.message}`);
      clientId = (data as any).id;
    }
    if (clientId !== inst.client_id) await this.saas.patch(inst.id, { client_id: clientId });

    // Importes tal como los ha cobrado Stripe: base e impuesto.
    const base = +(Number(inv.total_excluding_tax ?? inv.subtotal_excluding_tax ?? inv.subtotal ?? inv.amount_paid ?? 0) / 100).toFixed(2) || amount;
    const tax = Math.max(0, +(amount - base).toFixed(2));
    const taxRate = base > 0 && tax > 0 ? +((tax / base) * 100).toFixed(2) : 0;
    const start = Number(this.feeLine(inv)?.period?.start ?? 0);
    const period = start ? `${fmtDate(new Date(start * 1000), false)} – ${fmtDate(new Date(periodEnd * 1000), false)}` : `hasta el ${fmtDate(new Date(periodEnd * 1000), false)}`;

    const invoice = await this.invoices.create(tenantId, {
      client_id: clientId!, type: 'invoice', currency, tax_rate: taxRate,
      items: this.invoiceItems(inv, base, `Licencia ${this.productOf(inst) === 'oneway' ? 'del programa' : `de ${planName(this.productOf(inst), this.planOf(inst))}`} (${inst.slug}) · ${period}`),
      notes: `Cobrado por suscripción en Stripe (${inv.number ?? inv.id}).`,
    } as any, { skipPaymentLink: true });
    // Ya está cobrada: pasa directamente a pagada, sin el correo de «factura pendiente de pago».
    const now = new Date().toISOString();
    const { error } = await this.sb.from('invoices').update({ status: 'paid', sent_at: now, paid_at: now }).eq('id', invoice.id);
    if (error) throw new Error(`factura: ${error.message}`);
    await this.saas.log(inst.id, 'factura_creada', { invoice_id: invoice.id, number: invoice.invoice_number, amount, currency }, 'stripe');
    return invoice;
  }

  /**
   * Una línea de factura por cada línea cobrada (cuota y, la primera vez, configuración inicial).
   * Si las líneas de Stripe no suman la base cobrada (descuentos, impuestos incluidos…), una sola línea con el total.
   */
  private invoiceItems(inv: any, base: number, feeLabel: string) {
    const single = [{ description: feeLabel, quantity: 1, unit_price: base }];
    const lines = ((inv?.lines?.data ?? []) as any[]).filter(l => Number(l?.amount ?? 0) !== 0);
    if (lines.length < 2) return single;
    const isSeat = (l: any) => /usuario adicional/i.test(String(l?.description ?? ''));
    const items = lines.map(l => ({
      description: isSeat(l) ? `Usuarios adicionales (${Number(l.quantity ?? 1)})${l.proration ? ' · parte proporcional' : ''}` : this.isFeeLine(l) ? `${feeLabel}${l.proration ? ' · parte proporcional' : ''}` : String(l.description || SETUP_LABEL).replace(/^\d+\s*[×x]\s*/, '').replace(/\s*\(at .*\)$/i, '').slice(0, 200),
      quantity: 1, unit_price: +(Number(l.amount) / 100).toFixed(2),
    }));
    const sum = +items.reduce((a, i) => a + i.unit_price, 0).toFixed(2);
    return Math.abs(sum - base) < 0.01 ? items : single;
  }

  private async onPaymentFailed(inv: any) {
    const subId = this.subscriptionOf(inv);
    if (!subId) return;
    const inst = await this.instanceOf(subId, null);
    if (!inst || !['trial', 'active', 'expired'].includes(inst.status)) return;
    // Una prueba todavía en plazo no se corta por un primer intento de cobro fallido.
    if (inst.status === 'trial') { await this.saas.log(inst.id, 'cobro_fallido', { stripe_invoice: inv.id }, 'stripe'); return; }
    const suspended = await this.saas.suspend(inst.id, 'payment', 'stripe');
    if (suspended.email) {
      let url = this.saas.payLink(suspended);
      if (inv.hosted_invoice_url) url = inv.hosted_invoice_url;
      await this.notifications.sendSaasEmail({
        to: suspended.email, subject: 'No hemos podido cobrar tu cuota: acceso en pausa', kicker: 'Tu licencia', tone: 'warning', title: 'El cobro de la cuota ha fallado',
        paragraphs: [`No hemos podido cobrar la cuota de <strong>${suspended.url}</strong>, así que el acceso queda en pausa.`, '<strong>Tus datos se conservan.</strong> En cuanto se complete el pago, el acceso vuelve solo, sin que tengas que hacer nada más.'],
        button: { label: 'Completar el pago', url },
      });
    }
  }

  private async onSubscriptionDeleted(sub: any) {
    const inst = await this.instanceOf(this.id(sub), null);
    if (!inst) return;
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
}
