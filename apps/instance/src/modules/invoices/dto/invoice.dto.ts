import { IsString, IsOptional, IsUUID, IsNumber, IsArray, IsEnum, ValidateNested, Min , ValidateIf, Matches } from 'class-validator';
import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';

export class InvoiceItemDto {
  @IsOptional() @IsString() id?: string;
  @IsString()               description: string;
  @IsNumber()               quantity: number;
  @IsNumber()               unit_price: number;
  @IsOptional() @IsNumber() tax_rate?: number;
}

export class CreateInvoiceDto {
  @IsUUID()                 client_id: string;
  @IsOptional() @IsUUID()  project_id?: string;
  @IsEnum(['invoice','quote']) type: 'invoice' | 'quote';
  @IsArray() @ValidateNested({ each: true }) @Type(() => InvoiceItemDto) items: InvoiceItemDto[];
  @IsOptional() @IsNumber() tax_rate?: number;
  @IsOptional() @IsNumber() discount_amount?: number;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() terms?: string;
  @IsOptional() @IsString() due_date?: string;
  @IsOptional() @IsUUID()  template_id?: string;
  @ValidateIf(o => o.payment_link != null && o.payment_link !== '') @Matches(/^https:\/\/[^\s<>"']{4,500}$/, { message: 'El enlace de pago debe empezar por https://' }) payment_link?: string;
  @IsOptional() @IsEnum(['full', 'split_50_50']) payment_plan?: string;
  // Datos fiscales (Veri*factu)
  /** F1 completa (por defecto) o F2 simplificada. Las rectificativas las crea el programa. */
  @IsOptional() @IsEnum(['F1', 'F2']) invoice_kind?: string;
  /** Fecha de la operación, si no es la de emisión (AAAA-MM-DD). */
  @IsOptional() @IsString() operation_date?: string;
  /** Por qué las líneas sin IVA no lo llevan: E1–E6 exenta, N1/N2 no sujeta, S2 inversión del sujeto pasivo. */
  @IsOptional() @IsEnum(['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'N1', 'N2', 'S2']) zero_tax_reason?: string;
}

export class UpdateInvoiceDto extends PartialType(CreateInvoiceDto) {
  @ValidateIf(o => o.payment_link != null && o.payment_link !== '') @Matches(/^https:\/\/[^\s<>"']{4,500}$/, { message: 'El enlace de pago debe empezar por https://' }) payment_link?: string;
}

export class UpdateInvoiceStatusDto {
  @IsEnum(['draft','sent','viewed','paid','partially_paid','refunded','overdue','cancelled','converted','accepted'])
  status: string;
}
