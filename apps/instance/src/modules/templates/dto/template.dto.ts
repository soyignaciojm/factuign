import { IsString, IsEnum, IsOptional, IsBoolean, IsArray } from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';

export class CreateTemplateDto {
  @IsString()               name: string;
  @IsEnum(['invoice','quote']) type: 'invoice' | 'quote';
  @IsOptional() @IsString() html_content?: string;
  @IsOptional() @IsString() ycloud_name?: string;
  @IsOptional() @IsString() logo_url?: string;
  @IsOptional()             colors?: Record<string, string>;
  @IsOptional() @IsArray()  variables?: { key: string; label: string; required?: boolean }[];
  @IsOptional() @IsBoolean() is_default?: boolean;
}
export class UpdateTemplateDto extends PartialType(CreateTemplateDto) {}
