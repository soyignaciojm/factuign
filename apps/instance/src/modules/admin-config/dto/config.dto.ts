import { IsString, IsOptional, IsNumber } from 'class-validator';
import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';

export class StripeConfigDto {
  @IsOptional() @IsString() secret_key?: string;
  @IsOptional() @IsString() publishable_key?: string;
  @IsOptional() @IsString() webhook_secret?: string;
}

export class YCloudConfigDto {
  @IsOptional() @IsString() api_key?: string;
  @IsOptional() @IsString() phone_number_id?: string;
}

export class SystemeConfigDto {
  @IsOptional() @IsString() mcp_key?: string;
  @IsOptional() @IsString() lead_tag?: string;
}

export class SmtpConfigDto {
  @IsOptional() @IsString()  host?: string;
  @IsOptional() @IsNumber() @Type(() => Number) port?: number;
  @IsOptional() @IsString()  user?: string;
  @IsOptional() @IsString()  pass?: string;
  @IsOptional() @IsString()  from?: string;
}
