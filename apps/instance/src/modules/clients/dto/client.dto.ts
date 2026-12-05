import { IsString, IsEmail, IsOptional, IsObject, IsBoolean, IsIn } from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';

export class CreateClientDto {
  @IsString()               name: string;
  @IsEmail()                email: string;
  @IsOptional() @IsString() phone_whatsapp?: string;
  @IsOptional() @IsString() company?: string;
  @IsOptional() @IsString() nif_cif?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() postal_code?: string;
  @IsOptional() @IsString() country?: string;
  /** Cómo se identifica quien no tiene NIF español: 02 NIF-IVA, 03 pasaporte, 04 documento de su país, 05 certificado de residencia, 06 otro, 07 no censado. Vacío = NIF español. */
  @Transform(({ value }) => (value === '' ? null : value)) @IsOptional() @IsIn(['02', '03', '04', '05', '06', '07']) id_type?: string | null;
  @IsOptional() @IsObject() custom_data?: Record<string, unknown>;
  // CRM fields
  @IsOptional() @IsString() website?: string;
  @IsOptional() @IsString() contact_name?: string;
  @IsOptional() @IsString() contact_phone?: string;
  @IsOptional() @IsString() contact_email?: string;
  @IsOptional() @IsString() billing_name?: string;
  @IsOptional() @IsString() billing_email?: string;
  @IsOptional() @IsString() billing_phone?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsBoolean() from_systeme?: boolean;
}
export class UpdateClientDto extends PartialType(CreateClientDto) {}
