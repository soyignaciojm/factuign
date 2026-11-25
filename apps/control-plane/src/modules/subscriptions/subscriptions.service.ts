import { Injectable, Inject, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import Stripe from 'stripe';
import { CP_SUPABASE } from '../../config/supabase';
import { LicensesService } from '../licenses/licenses.service';

@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name);
  private stripe: Stripe;

  constructor(
    private config: ConfigService,
    private licenses: LicensesService,
    @Inject(CP_SUPABASE) private sb: SupabaseClient,
  ) {
    const key = config.get<string>('STRIPE_SECRET_KEY') ?? '';
    this.stripe = new Stripe(key, { apiVersion: '2026-05-27.dahlia' });
  }

  /** Crea cliente en Stripe y suscripción mensual para un nuevo cliente */
  async createSubscription(instanceId: string, email: string, name: string) {
    const priceId = this.config.get<string>('STRIPE_PRICE_ID_MONTHLY');
    if (!priceId) throw new BadRequestException('STRIPE_PRICE_ID_MONTHLY not configured');

    const customer = await this.stripe.customers.create({
      email, name,
      metadata: { instance_id: instanceId },
    });

    const subscription = await this.stripe.subscriptions.create({
      customer: customer.id,
      items:    [{ price: priceId }],
      metadata: { instance_id: instanceId },
      trial_period_days: 14,
      payment_behavior: 'default_incomplete',
      expand: ['latest_invoice.payment_intent'],
    });

    // Guardar en BD
    await this.sb.from('cp_instances').update({
      stripe_customer_id:        customer.id,
      stripe_subscription_id:    subscription.id,
      stripe_subscription_status: subscription.status,
      trial_ends_at: subscription.trial_end
        ? new Date(subscription.trial_end * 1000).toISOString()
        : null,
      updated_at: new Date().toISOString(),
    }).eq('id', instanceId);

    // Emitir licencia de prueba (14 días)
    const trialEnd = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
    const licenseKey = await this.licenses.renewLicense(instanceId);

    this.logger.log(`Subscription created for instance ${instanceId} (trial until ${trialEnd.toISOString()})`);
    return { subscription_id: subscription.id, license_key: licenseKey, trial_end: trialEnd };
  }

  /** Procesa eventos webhook de Stripe (suscripciones de clientes de Ignacio) */
  async handleStripeEvent(rawBody: Buffer, signature: string): Promise<void> {
    const secret = this.config.get<string>('STRIPE_WEBHOOK_SECRET') ?? '';
    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(rawBody, signature, secret);
    } catch {
      throw new BadRequestException('Invalid Stripe signature');
    }

    const sub = event.data.object as Stripe.Subscription;
    const instanceId = sub.metadata?.instance_id;

    // Registrar evento
    await this.sb.from('cp_stripe_events').upsert({
      stripe_event_id: event.id,
      event_type: event.type,
      instance_id: instanceId ?? null,
      payload: event as any,
    }, { onConflict: 'stripe_event_id' });

    if (!instanceId) return;

    switch (event.type) {
      case 'invoice.paid':
        // Pago exitoso — renovar licencia 1 mes
        await this.sb.from('cp_instances').update({
          status: 'active',
          stripe_subscription_status: 'active',
          updated_at: new Date().toISOString(),
        }).eq('id', instanceId);
        await this.licenses.renewLicense(instanceId, 1);
        this.logger.log(`Invoice paid — license renewed for instance ${instanceId}`);
        break;

      case 'invoice.payment_failed':
        // Pago fallido — suspender (la instancia entra en grace period)
        await this.licenses.suspend(instanceId);
        this.logger.warn(`Payment failed — instance ${instanceId} suspended`);
        break;

      case 'customer.subscription.deleted':
        await this.sb.from('cp_instances').update({
          status: 'cancelled',
          stripe_subscription_status: 'cancelled',
          updated_at: new Date().toISOString(),
        }).eq('id', instanceId);
        this.logger.warn(`Subscription cancelled for instance ${instanceId}`);
        break;

      case 'customer.subscription.updated':
        await this.sb.from('cp_instances').update({
          stripe_subscription_status: sub.status,
          updated_at: new Date().toISOString(),
        }).eq('id', instanceId);
        break;
    }

    await this.sb.from('cp_stripe_events')
      .update({ processed: true }).eq('stripe_event_id', event.id);
  }
}
