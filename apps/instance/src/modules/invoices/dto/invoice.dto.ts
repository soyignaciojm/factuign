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
}

export class UpdateInvoiceDto extends PartialType(CreateInvoiceDto) {
  @ValidateIf(o => o.payment_link != null && o.payment_link !== '') @Matches(/^https:\/\/[^\s<>"']{4,500}$/, { message: 'El enlace de pago debe empezar por https://' }) payment_link?: string;
}

export class UpdateInvoiceStatusDto {
  @IsEnum(['draft','sent','viewed','paid','partially_paid','refunded','overdue','cancelled','converted','accepted'])
  status: string;
}
