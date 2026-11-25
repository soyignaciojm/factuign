import { IsUUID, IsOptional, IsString } from 'class-validator';

export class CreatePaymentIntentDto {
  @IsUUID() invoice_id: string;
  @IsOptional() @IsString() description?: string;
}
