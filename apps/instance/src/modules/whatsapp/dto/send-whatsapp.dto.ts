import { IsUUID, IsOptional, IsString } from 'class-validator';

export class SendInvoiceWhatsappDto {
  @IsUUID()                 invoice_id: string;
  @IsOptional() @IsString() phone?: string;         // override si no está en el cliente
  @IsOptional() @IsString() template_name?: string; // plantilla YCloud
  @IsOptional() @IsString() message?: string;       // mensaje libre (sin plantilla)
}
