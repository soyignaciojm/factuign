import { Injectable, Inject, BadRequestException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import Stripe from 'stripe';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { SupabaseService } from '../../common/supabase.service';

/** ¿Lo cobrado (en céntimos) cubre el total de la factura? Se admite un céntimo de redondeo. */
export function coversTotal(amountCents: number | null | undefined, total: number | null | undefined): boolean {
  return Number(amountCents ?? 0) + 1 >= Math.round(Number(total ?? 0) * 100);
}

/** ¿El texto nombra exactamente ese número de factura? («F-12» no vale para «F-123»). */
export function mentions(text: string, invoiceNumber: string): boolean {
  const n = invoiceNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9])${n}($|[^A-Za-z0-9])`).test(text);
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private stripe: Stripe | null = null;

  constructor(
    private config: ConfigService,
    private sb: SupabaseService,
    @Inject(SUPABASE_ADMIN) private client: SupabaseClient,
  ) {
    const key = config.get<string>('STRIPE_SECRET_KEY');
    if (key) this.stripe = new Stripe(key, { apiVersion: '2026-05-27.dahlia' });
  }

  private getStripe(): Stripe {
    if (!this.stripe) throw new BadRequestException('Stripe not configured. Add STRIPE_SECRET_KEY in Settings → Integrations.');
    return this.stripe;
  }

  /** Crea un Payment Intent en Stripe y lo vincula a la factura */
  async createPaymentIntent(tenantId: string, invoiceId: string) {
    const stripe = this.getStripe();
    const invoice = await this.sb.findOne<any>('invoices', invoiceId, tenantId, '*, client:clients(name,email)');

    if (invoice.stripe_payment_intent_id) {
      // Ya tiene PI — recuperarlo
      const existing = await stripe.paymentIntents.retrieve(invoice.stripe_payment_intent_id);
      return { client_secret: existing.client_secret, payment_intent_id: existing.id, payment_link: invoice.stripe_payment_link };
    }

    const amount = Math.round(invoice.total * 100); // céntimos
    const pi = await stripe.paymentIntents.create({
      amount,
      currency: (invoice.currency ?? 'EUR').toLowerCase(),
      description: `${invoice.invoice_number} — ${invoice.client?.name ?? ''}`,
      metadata: { invoice_id: invoiceId, tenant_id: tenantId },
      receipt_email: invoice.client?.email,
    });

    // Crear payment link simple
    const appUrl = this.config.get('APP_URL', 'http://localhost:4000');
    const paymentLink = `${appUrl}/pay/${invoiceId}?pi=${pi.client_secret}`;

    await this.client.from('invoices')
      .update({ stripe_payment_intent_id: pi.id, stripe_payment_link: paymentLink })
      .eq('id', invoiceId);

    this.logger.log(`Payment Intent created: ${pi.id} for invoice ${invoice.invoice_number}`);
    return { client_secret: pi.client_secret, payment_intent_id: pi.id, payment_link: paymentLink };
  }

  /** Procesa eventos webhook de Stripe */
  async handleStripeEvent(tenantId: string, event: Stripe.Event) {
    const { data: { object: obj } } = event as any;

    // checkout.session.completed → pago completado via Payment Link
    if (event.type === 'checkout.session.completed') {
      const invoiceId = obj.metadata?.invoice_id;
      if (!invoiceId) return;
      await this.client.from('stripe_events').upsert({
        tenant_id: tenantId, stripe_event_id: event.id, event_type: event.type,
        invoice_id: invoiceId, amount: obj.amount_total ? obj.amount_total / 100 : null,
        currency: obj.currency?.toUpperCase(), payload: event as any,
        processed: true, processed_at: new Date().toISOString(),
      }, { onConflict: 'stripe_event_id' });
      // Un enlace de pago antiguo sigue cobrando el importe con el que se creó: si la factura ha subido
      // después, lo cobrado no la cubre y no se da por pagada.
      const { data: inv } = await this.client.from('invoices').select('total, invoice_number').eq('id', invoiceId).eq('tenant_id', tenantId).maybeSingle();
      if (!inv) return;
      if (obj.payment_status === 'unpaid' || !coversTotal(obj.amount_total, (inv as any).total)) {
        this.logger.warn(`Cobro por enlace de pago que no cubre la factura ${(inv as any).invoice_number}: cobrado ${(obj.amount_total ?? 0) / 100}, total ${(inv as any).total}. No se marca como pagada.`);
        return;
      }
      await this.client.from('invoices')
        .update({ status: 'paid', paid_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('id', invoiceId).eq('tenant_id', tenantId);
      this.logger.log(`Invoice ${invoiceId} → paid via checkout.session.completed`);
      return;
    }

    const pi = obj;
    const invoiceId = pi.metadata?.invoice_id;
    if (!invoiceId) return;

    // Para 50/50: el estado depende de la fase del pago
    const phase = pi.metadata?.payment_phase; // 'deposit' | 'final' | 'full' | undefined

    let newStatus: string | null = null;
    if (event.type === 'payment_intent.succeeded') {
      // Lo cobrado tiene que corresponder a la factura: entera, o la mitad si es uno de los dos plazos.
      const { data: inv } = await this.client.from('invoices').select('total, invoice_number').eq('id', invoiceId).eq('tenant_id', tenantId).maybeSingle();
      const total = Number((inv as any)?.total ?? 0);
      const got = pi.amount_received ?? pi.amount;
      const half = phase === 'deposit' || phase === 'final';
      if (!inv) {
        newStatus = null;
      } else if (!coversTotal(got, half ? total / 2 : total)) {
        this.logger.warn(`Cobro que no cubre la factura ${(inv as any).invoice_number}: cobrado ${(got ?? 0) / 100}, total ${total} (${phase ?? 'pago único'}). No se cambia su estado.`);
      } else if (phase === 'deposit') {
        newStatus = 'partially_paid'; // primer pago recibido
      } else {
        newStatus = 'paid'; // pago único o segundo pago
      }
    } else if (event.type === 'payment_intent.payment_failed') {
      newStatus = 'overdue';
    } else if (event.type === 'charge.refunded') {
      newStatus = 'refunded';
    }

    // Guardar evento en stripe_events
    await this.client.from('stripe_events').upsert({
      tenant_id: tenantId,
      stripe_event_id: event.id,
      event_type: event.type,
      invoice_id: invoiceId,
      amount: pi.amount ? pi.amount / 100 : null,
      currency: pi.currency?.toUpperCase(),
      payload: event as any,
      processed: !!newStatus,
      processed_at: newStatus ? new Date().toISOString() : null,
    }, { onConflict: 'stripe_event_id' });

    if (newStatus) {
      const extra: Record<string, any> = {};
      if (newStatus === 'paid') extra.paid_at = new Date().toISOString();
      await this.client.from('invoices')
        .update({ status: newStatus, ...extra, updated_at: new Date().toISOString() })
        .eq('id', invoiceId).eq('tenant_id', tenantId);
      this.logger.log(`Invoice ${invoiceId} → ${newStatus} (${event.type}, phase=${phase ?? 'full'})`);
    }
  }

  /** Lista transacciones Stripe del tenant */
  async listTransactions(tenantId: string, query: any) {
    const page  = query.page  ? parseInt(query.page)  : 1;
    const limit = Math.min(query.limit ? parseInt(query.limit) : 20, 100);
    const from  = (page - 1) * limit;

    const { data, error, count } = await this.client
      .from('stripe_events')
      .select('*, invoice:invoices(invoice_number,total,currency,client:clients(name))', { count: 'exact' })
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .range(from, from + limit - 1);

    if (error) throw new BadRequestException(error.message);
    return { data: data ?? [], total: count ?? 0, page, limit };
  }

  /** Verifica el estado real del Payment Intent en Stripe y actualiza la factura si ya se pagó */
  async verifyPayment(tenantId: string, invoiceId: string) {
    const stripe = this.getStripe();

    const { data: invoice, error } = await this.client
      .from('invoices')
      .select('id, invoice_number, status, total, currency, stripe_payment_intent_id, stripe_payment_link, payment_link')
      .eq('id', invoiceId)
      .eq('tenant_id', tenantId)
      .single();

    if (error || !invoice) throw new BadRequestException('Factura no encontrada');

    const hasPaymentRef = invoice.stripe_payment_intent_id || invoice.stripe_payment_link || invoice.payment_link;
    if (!hasPaymentRef) {
      throw new BadRequestException('Esta factura no tiene ningún método de pago Stripe vinculado');
    }

    // Caso 1: tiene Payment Intent directo
    if (invoice.stripe_payment_intent_id) {
      const pi = await stripe.paymentIntents.retrieve(invoice.stripe_payment_intent_id);
      this.logger.log(`Verify PI ${pi.id} for ${invoice.invoice_number}: status=${pi.status}`);

      if (pi.status === 'succeeded' && invoice.status !== 'paid') {
        // El pago guardado puede ser solo el primer plazo (50 %): eso no es la factura pagada.
        if (pi.metadata?.payment_phase === 'deposit' || !coversTotal(pi.amount, invoice.total)) {
          const later = await this.findSucceededIntent(invoiceId, invoice.invoice_number, pi.id);
          if (later && later.metadata?.payment_phase !== 'deposit') {
            await this._markInvoicePaid(tenantId, invoiceId, later.id, later.amount / 100, later.currency, later as any, 'payment_intent.succeeded', new Date(later.created * 1000).toISOString());
            return { synced: true, pi_status: 'succeeded', invoice_status: 'paid' };
          }
          if (invoice.status !== 'partially_paid') {
            await this.client.from('invoices').update({ status: 'partially_paid', updated_at: new Date().toISOString() }).eq('id', invoiceId).eq('tenant_id', tenantId);
          }
          return { synced: invoice.status !== 'partially_paid', pi_status: pi.status, invoice_status: 'partially_paid', message: 'Está cobrado el primer plazo; falta el resto.' };
        }
        await this._markInvoicePaid(tenantId, invoiceId, pi.id, pi.amount / 100, pi.currency, pi as any, 'payment_intent.succeeded');
        return { synced: true, pi_status: pi.status, invoice_status: 'paid' };
      }
      // El PI guardado puede ser un intento abandonado: cada visita al portal crea uno nuevo y pisa el anterior.
      // Antes de dar la factura por no pagada, se busca en Stripe otro pago completado de esta misma factura.
      if (pi.status !== 'succeeded' && invoice.status !== 'paid') {
        const paid = await this.findSucceededIntent(invoiceId, invoice.invoice_number);
        if (paid && paid.metadata?.payment_phase !== 'deposit') {
          this.logger.log(`Verify ${invoice.invoice_number}: el PI guardado está ${pi.status}, pero ${paid.id} sí está cobrado`);
          await this._markInvoicePaid(tenantId, invoiceId, paid.id, paid.amount / 100, paid.currency, paid as any, 'payment_intent.succeeded', new Date(paid.created * 1000).toISOString());
          await this.client.from('invoices').update({ stripe_payment_intent_id: paid.id }).eq('id', invoiceId).eq('tenant_id', tenantId);
          return { synced: true, pi_status: 'succeeded', invoice_status: 'paid' };
        }
      }
      return { synced: false, pi_status: pi.status, invoice_status: invoice.status };
    }

    // Caso 2: tiene Payment Link de Stripe (buy.stripe.com/...) en stripe_payment_link o payment_link
    const since = Math.floor(Date.now() / 1000) - 60 * 24 * 3600;
    const currency = (invoice.currency ?? 'EUR').toLowerCase();
    const amountCents = Math.round(invoice.total * 100);

    const sessions = await stripe.checkout.sessions.list({
      limit: 100,
      created: { gte: since },
      expand: ['data.payment_intent'],
    });

    // El cobro tiene que ser de esta factura: los enlaces que crea el programa llevan su identificador.
    // Antes valía cualquier cobro del mismo importe hecho en la cuenta en los últimos 60 días.
    const done = sessions.data.filter(s => s.status === 'complete' && s.payment_status !== 'unpaid' && s.currency === currency);
    const own = done.filter(s => s.metadata?.invoice_id === invoiceId);
    const match = own.find(s => coversTotal(s.amount_total, invoice.total));
    if (!match) {
      const short = own[0];
      const sameAmount = done.some(s => !s.metadata?.invoice_id && s.amount_total === amountCents);
      const message = short
        ? `Hay un cobro de esta factura, pero de ${((short.amount_total ?? 0) / 100).toLocaleString('es-ES')} y no cubre su total. No se marca como pagada.`
        : sameAmount
          ? 'Hay un cobro del mismo importe en Stripe, pero no se puede asegurar que sea de esta factura (no lleva su referencia). Si lo es, márcala como pagada a mano.'
          : 'No se encontró ningún cobro de esta factura en Stripe en los últimos 60 días.';
      this.logger.log(`Verify payment link for ${invoice.invoice_number}: sin cobro propio que cubra el total`);
      return { synced: false, invoice_status: invoice.status, message };
    }

    this.logger.log(`Verify payment link for ${invoice.invoice_number}: found=${!!match}`);

    if (match && invoice.status !== 'paid') {
      const pi = match.payment_intent as Stripe.PaymentIntent | null;
      const piId = pi?.id ?? `session_${match.id}`;
      const amount = (match.amount_total ?? amountCents) / 100;

      await this._markInvoicePaid(tenantId, invoiceId, piId, amount, currency, match as any, 'checkout.session.completed');

      // Guarda también el stripe_payment_intent_id para futuras verificaciones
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

  /** Busca en Stripe un pago completado de esta factura (por metadata.invoice_id o por su número en la descripción). */
  private async findSucceededIntent(invoiceId: string, invoiceNumber?: string | null, except?: string): Promise<Stripe.PaymentIntent | null> {
    const stripe = this.getStripe();
    let seen = 0;
    for await (const pi of stripe.paymentIntents.list({ limit: 100 })) {
      if (pi.status === 'succeeded' && pi.id !== except && (
        pi.metadata?.invoice_id === invoiceId ||
        (!!invoiceNumber && mentions(String(pi.description ?? ''), invoiceNumber))
      )) return pi;
      if (++seen >= 1000) break;
    }
    return null;
  }

  private async _markInvoicePaid(
    tenantId: string, invoiceId: string, stripeRef: string,
    amount: number, currency: string, payload: any, eventType: string, paidAt?: string,
  ) {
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

  /** Balance del negocio en Stripe */
  async getBalance() {
    const stripe = this.getStripe();
    const balance = await stripe.balance.retrieve();
    return {
      available: balance.available.map(b => ({ amount: b.amount / 100, currency: b.currency.toUpperCase() })),
      pending:   balance.pending.map(b => ({ amount: b.amount / 100, currency: b.currency.toUpperCase() })),
    };
  }

  /**
   * Libro completo de la cuenta de Stripe, organizado por categorías: todo lo que ha entrado
   * (facturas de factuIGN, suscripciones/ventas de fuera, otros cobros), lo que se ha quedado Stripe
   * (comisiones y cuotas), lo enviado al banco, reembolsos/disputas y los intentos sin completar.
   * Los importes van en la moneda de liquidación de la cuenta; se conserva el importe original cobrado.
   */
  async getLedger(tenantId: string) {
    const stripe = this.getStripe() as any;
    const MAX = 2000;

    const txns: any[] = [];
    for await (const t of stripe.balanceTransactions.list({ limit: 100, expand: ['data.source'] })) {
      txns.push(t);
      if (txns.length >= MAX) break;
    }
    const intents: any[] = [];
    for await (const pi of stripe.paymentIntents.list({ limit: 100 })) {
      if (pi.status !== 'succeeded') intents.push(pi);
      if (intents.length >= 500) break;
    }
    const [account, balance] = await Promise.all([stripe.accounts.retrieve(), stripe.balance.retrieve()]);

    const { data: invoices } = await this.client
      .from('invoices').select('id, invoice_number, status, total, currency, stripe_payment_intent_id, payment_plan_deposit_pi, client:clients(name)')
      .eq('tenant_id', tenantId);
    const inv = (invoices ?? []) as any[];
    const findInvoice = (src: any) => {
      const pi = typeof src?.payment_intent === 'string' ? src.payment_intent : src?.payment_intent?.id;
      const desc = String(src?.description ?? '');
      return inv.find(i => i.id === src?.metadata?.invoice_id)
        ?? (pi ? inv.find(i => i.stripe_payment_intent_id === pi || i.payment_plan_deposit_pi === pi) : undefined)
        ?? inv.find(i => i.invoice_number && desc.includes(i.invoice_number));
    };

    const cents = (n: number) => Math.round(n) / 100;
    const iso = (ts: number) => new Date(ts * 1000).toISOString();
    const rows: any[] = [];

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
          // Cobrada en Stripe pero factuIGN no la tiene como pagada: hay que verificarla.
          mismatch: invoice && !['paid', 'partially_paid', 'refunded'].includes(invoice.status) ? invoice.status : null,
        });
        if (t.fee) {
          rows.push({
            ...base, id: `${t.id}_fee`, category: 'fees',
            label: `Comisión del cobro: ${label}`,
            detail: (t.fee_details ?? []).map((f: any) => `${f.description ?? f.type} ${cents(f.amount).toFixed(2)}`).join(' · '),
            amount: -cents(t.fee), fee: 0, net: -cents(t.fee), original_amount: null, original_currency: null, invoice_number: null, mismatch: null,
          });
        }
      } else if (t.type === 'payout') {
        rows.push({ ...base, id: t.id, category: 'payouts', label: 'Transferencia a tu banco',
          detail: src?.arrival_date ? `Llegada: ${iso(src.arrival_date).slice(0, 10)}` : '',
          amount: cents(t.amount), fee: 0, net: cents(t.net), original_amount: null, original_currency: null, invoice_number: null, mismatch: null });
      } else if (/refund|dispute|chargeback/.test(t.type)) {
        rows.push({ ...base, id: t.id, category: 'refunds', label: t.description || (t.type.includes('dispute') ? 'Disputa' : 'Reembolso'), detail: '',
          amount: cents(t.amount), fee: cents(t.fee), net: cents(t.net), original_amount: null, original_currency: null, invoice_number: null, mismatch: null });
      } else if (/fee|tax/.test(t.type)) {
        rows.push({ ...base, id: t.id, category: 'fees', label: t.description || 'Cuota de Stripe', detail: '',
          amount: cents(t.amount), fee: 0, net: cents(t.net), original_amount: null, original_currency: null, invoice_number: null, mismatch: null });
      } else {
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

    const sum = (cat: string | string[]) => rows.filter(r => (Array.isArray(cat) ? cat.includes(r.category) : r.category === cat)).reduce((a, r) => a + r.amount, 0);
    const income = sum(['invoices', 'subscriptions', 'other_income']);
    const fees = sum('fees');
    const round = (n: number) => Math.round(n * 100) / 100;

    return {
      account: {
        name: account?.business_profile?.name ?? account?.settings?.dashboard?.display_name ?? '',
        currency: String(account?.default_currency ?? 'usd').toUpperCase(),
        live: !!account?.charges_enabled,
      },
      balance: {
        available: balance.available.map((b: any) => ({ amount: b.amount / 100, currency: b.currency.toUpperCase() })),
        pending: balance.pending.map((b: any) => ({ amount: b.amount / 100, currency: b.currency.toUpperCase() })),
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
}
