import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import Stripe from 'stripe';
import { SupabaseService } from '../../common/supabase.service';
export declare class PaymentsService {
    private config;
    private sb;
    private client;
    private readonly logger;
    private stripe;
    constructor(config: ConfigService, sb: SupabaseService, client: SupabaseClient);
    private getStripe;
    createPaymentIntent(tenantId: string, invoiceId: string): Promise<{
        client_secret: string | null;
        payment_intent_id: string;
        payment_link: any;
    }>;
    handleStripeEvent(tenantId: string, event: Stripe.Event): Promise<void>;
    listTransactions(tenantId: string, query: any): Promise<{
        data: any[];
        total: number;
        page: number;
        limit: number;
    }>;
    verifyPayment(tenantId: string, invoiceId: string): Promise<{
        synced: boolean;
        pi_status: import("node_modules/stripe/cjs/resources/PaymentIntents").PaymentIntent.Status;
        invoice_status: any;
        session_id?: undefined;
        already_paid?: undefined;
        message?: undefined;
    } | {
        synced: boolean;
        session_id: string;
        invoice_status: string;
        pi_status?: undefined;
        already_paid?: undefined;
        message?: undefined;
    } | {
        synced: boolean;
        already_paid: boolean;
        invoice_status: string;
        pi_status?: undefined;
        session_id?: undefined;
        message?: undefined;
    } | {
        synced: boolean;
        invoice_status: any;
        message: string;
        pi_status?: undefined;
        session_id?: undefined;
        already_paid?: undefined;
    }>;
    private _markInvoicePaid;
    getBalance(): Promise<{
        available: {
            amount: number;
            currency: string;
        }[];
        pending: {
            amount: number;
            currency: string;
        }[];
    }>;
}
