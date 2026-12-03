import { Injectable, Inject, Logger, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import Stripe from 'stripe';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { InvoicesService } from '../invoices/invoices.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AdminConfigService } from '../admin-config/admin-config.service';
import { SaasService } from './saas.service';
import { DAY, SaasInstance, fmtDate } from './saas.util';

/** Días de margen sobre el fin del periodo cobrado, por si la renovación tarda en llegar. */
const MARGIN_DAYS = 2;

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
  configured(): boolean { return !!this.env('STRIPE_SECRET_KEY') && !!this.env('SAAS_STRIPE_PRICE_ID'); }
  private stripe(): Stripe {
    const key = this.env('STRIPE_SECRET_KEY');
    if (!key) throw new ServiceUnavailableException('Stripe no está configurado.');
    if (!this.client || this.client.key !== key) this.client = { key, stripe: new Stripe(key) };
    return this.client.stripe;
  }

  // ── Precio de la suscripción ────────────────────────────────
  /** El precio que se cobra a quien contrata ahora. */
  async price() {
    const id = this.env('SAAS_STRIPE_PRICE_ID');
    if (!id || !this.env('STRIPE_SECRET_KEY')) return { configured: false as const };
    const p: any = await this.stripe().prices.retrieve(id, { expand: ['product'] });
    return {
      configured: true as const, amount: Number(p.unit_amount ?? 0) / 100, currency: String(p.currency ?? 'eur').toUpperCase(),
      interval: p.recurring?.interval ?? 'month', product: p.product?.name ?? '',
    };
  }

  /**
   * Cambia el precio. En Stripe un precio no se edita: se crea otro en el mismo producto y pasa a ser
   * el que se usa. Quien ya está suscrito sigue pagando lo que contrató.
   */
  async setPrice(amount: number, actor: string) {
    if (!Number.isFinite(amount) || amount < 1 || amount > 10000) throw new BadRequestException('El precio debe estar entre 1 y 10.000.');
    const current = this.env('SAAS_STRIPE_PRICE_ID');
    if (!current) throw new ServiceUnavailableException('El cobro con Stripe todavía no está configurado.');
    const stripe = this.stripe();
    const cents = Math.round(amount * 100);
    const old: any = await stripe.prices.retrieve(current);
    if (Number(old.unit_amount) === cents) return this.price();
    const product = this.id(old.product);
    if (!product) throw new ServiceUnavailableException('No se ha encontrado el producto en Stripe.');
    const created = await stripe.prices.create({
      product, unit_amount: cents, currency: old.currency, recurring: { interval: old.recurring?.interval ?? 'month' }, metadata: { saas: 'licencia' },
    } as any);
    await this.adminConfig.updateEnvVars({ SAAS_STRIPE_PRICE_ID: created.id });
    try {
      await stripe.products.update(product, { default_price: created.id });
      await stripe.prices.update(old.id, { active: false }); // deja de ofrecerse; las suscripciones que lo usan siguen igual
    } catch (err: any) { this.logger.warn(`precio anterior ${old.id}: ${err.message}`); }
    this.logger.log(`Precio de la suscripción: ${Number(old.unit_amount) / 100} → ${amount} ${String(old.currency).toUpperCase()} (${actor})`);
    return this.price();
  }

  // ── Enlace de pago ──────────────────────────────────────────
  /** Dirección para contratar (o, si ya es cliente de pago, para actualizar su tarjeta). */
  async payUrl(inst: SaasInstance): Promise<string> {
    if (!this.configured()) throw new ServiceUnavailableException('El pago en línea todavía no está disponible.');
    if (['deleted', 'deleting', 'pending_verification', 'waiting'].includes(inst.status) || !inst.email) throw new BadRequestException('Esta instalación no se puede contratar.');
    const stripe = this.stripe();
    const back = inst.url ?? this.saas.appUrl();

    if (inst.stripe_customer_id && inst.stripe_subscription_id) {
      try {
        const sub: any = await stripe.subscriptions.retrieve(inst.stripe_subscription_id);
        if (['active', 'past_due', 'unpaid', 'trialing'].includes(sub?.status)) {
          const portal = await stripe.billingPortal.sessions.create({ customer: inst.stripe_customer_id, return_url: back });
          return portal.url;
        }
      } catch (err: any) { this.logger.warn(`portal de pago de ${inst.slug}: ${err.message}`); }
    }

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: this.env('SAAS_STRIPE_PRICE_ID'), quantity: 1 }],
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
    } as any);
    if (!session.url) throw new ServiceUnavailableException('Stripe no ha devuelto la dirección de pago.');
    await this.saas.log(inst.id, 'pago_iniciado', { session: session.id });
    return session.url;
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
    return this.id(inv?.subscription) ?? this.id(inv?.parent?.subscription_details?.subscription) ?? this.id(inv?.lines?.data?.[0]?.subscription)
      ?? this.id(inv?.lines?.data?.[0]?.parent?.subscription_item_details?.subscription);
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

    let periodEnd = Number(inv.lines?.data?.[0]?.period?.end ?? 0);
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
    const start = Number(inv.lines?.data?.[0]?.period?.start ?? 0);
    const period = start ? `${fmtDate(new Date(start * 1000), false)} – ${fmtDate(new Date(periodEnd * 1000), false)}` : `hasta el ${fmtDate(new Date(periodEnd * 1000), false)}`;

    const invoice = await this.invoices.create(tenantId, {
      client_id: clientId!, type: 'invoice', currency, tax_rate: taxRate,
      items: [{ description: `Licencia del programa (${inst.slug}) · ${period}`, quantity: 1, unit_price: base }],
      notes: `Cobrado por suscripción en Stripe (${inv.number ?? inv.id}).`,
    } as any, { skipPaymentLink: true });
    // Ya está cobrada: pasa directamente a pagada, sin el correo de «factura pendiente de pago».
    const now = new Date().toISOString();
    const { error } = await this.sb.from('invoices').update({ status: 'paid', sent_at: now, paid_at: now }).eq('id', invoice.id);
    if (error) throw new Error(`factura: ${error.message}`);
    await this.saas.log(inst.id, 'factura_creada', { invoice_id: invoice.id, number: invoice.invoice_number, amount, currency }, 'stripe');
    return invoice;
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
