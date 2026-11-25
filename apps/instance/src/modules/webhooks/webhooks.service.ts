import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { PaymentsService } from '../payments/payments.service';
import { SupabaseService } from '../../common/supabase.service';

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(
    private config: ConfigService,
    private payments: PaymentsService,
    private sb: SupabaseService,
  ) {}

  /** Valida firma y procesa webhook de Stripe */
  async handleStripe(rawBody: Buffer, signature: string, tenantId: string): Promise<void> {
    const secret = this.config.get<string>('STRIPE_WEBHOOK_SECRET');
    if (!secret) {
      this.logger.warn('STRIPE_WEBHOOK_SECRET not set — skipping signature verification');
    }

    let event: Stripe.Event;
    try {
      const stripe = new Stripe(this.config.get<string>('STRIPE_SECRET_KEY') ?? '', { apiVersion: '2026-05-27.dahlia' });
      event = secret
        ? stripe.webhooks.constructEvent(rawBody, signature, secret)
        : JSON.parse(rawBody.toString());
    } catch (err: any) {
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
    } else {
      this.logger.log(`Stripe event not handled: ${event.type}`);
    }
  }

  private async logWebhook(
    tenantId: string, source: string, type: string,
    payload: unknown, validSig: boolean,
  ) {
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

  async getWebhookLogs(tenantId: string, query: any) {
    return this.sb.paginate('webhook_log', tenantId, {
      page: query.page, limit: query.limit, sort: 'created_at:desc',
    }, '*', q => query.source ? q.eq('source', query.source) : q);
  }
}
