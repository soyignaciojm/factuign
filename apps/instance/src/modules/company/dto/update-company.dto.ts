import { IsString, IsOptional, IsEmail, IsHexColor, IsNumber, Min, Max, Matches } from 'class-validator';
import { Transform } from 'class-transformer';

const emptyToUndefined = () => Transform(({ value }) => (value === '' || value === null) ? undefined : value);
const toNumber = () => Transform(({ value }) => (value === '' || value === null || value === undefined) ? undefined : Number(value));

export class UpdateCompanyDto {
  @IsOptional() @IsString()   name?: string;
  @IsOptional() @IsString()   logo_url?: string;
  @IsOptional() @IsString()   nif_cif?: string;
  @IsOptional() @IsString()   business_address?: string;
  /** País de la empresa, dos letras (ES, PT, US…). */
  @Transform(({ value }) => (value === '' || value == null) ? undefined : String(value).trim().toUpperCase()) @IsOptional() @Matches(/^[A-Z]{2}$/, { message: 'El país se escribe con dos letras (ES, PT, FR…)' }) country?: string;
  @IsOptional() @IsString()   phone?: string;
  @emptyToUndefined() @IsOptional() @IsEmail()    email?: string;
  @IsOptional()               bank_info?: Record<string, string>;
  @emptyToUndefined() @IsOptional() @IsHexColor() primary_color?: string;
  @emptyToUndefined() @IsOptional() @IsHexColor() secondary_color?: string;
  @IsOptional() @IsString()   invoice_prefix?: string;
  @IsOptional() @IsString()   quote_prefix?: string;
  @IsOptional() @IsString()   currency?: string;
  @toNumber() @IsOptional() @IsNumber() @Min(0) @Max(100) tax_rate?: number;
  @toNumber() @IsOptional() @IsNumber() payment_terms?: number;
  @IsOptional() @IsString()   footer_text?: string;
  @IsOptional() @IsString()   pdf_template?: string;
}
