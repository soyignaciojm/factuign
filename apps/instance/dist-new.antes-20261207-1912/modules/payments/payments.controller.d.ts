import { PaymentsService } from './payments.service';
import { CreatePaymentIntentDto } from './dto/payment.dto';
import type { AuthUser } from '../auth/types';
export declare class PaymentsController {
    private svc;
    constructor(svc: PaymentsService);
    list(u: AuthUser, q: any): Promise<{
        data: any[];
        total: number;
        page: number;
        limit: number;
    }>;
    balance(): Promise<{
        available: {
            amount: number;
            currency: string;
        }[];
        pending: {
            amount: number;
            currency: string;
        }[];
    }>;
    createIntent(u: AuthUser, dto: CreatePaymentIntentDto): Promise<{
        client_secret: string | null;
        payment_intent_id: string;
        payment_link: any;
    }>;
    verifyPayment(u: AuthUser, invoiceId: string): Promise<{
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
}
