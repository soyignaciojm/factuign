import { WhatsappService } from './whatsapp.service';
import { SendInvoiceWhatsappDto } from './dto/send-whatsapp.dto';
import type { AuthUser } from '../auth/types';
export declare class WhatsappController {
    private svc;
    constructor(svc: WhatsappService);
    send(u: AuthUser, dto: SendInvoiceWhatsappDto): Promise<{
        success: boolean;
        message_id: string | null;
        phone: any;
    }>;
    templates(): Promise<any>;
    status(req: any): Promise<void>;
}
