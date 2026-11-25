import { IsString, IsOptional, IsUUID, IsNumber, IsArray, Min } from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';

export class AnalyzeTranscriptionDto {
  @IsString()                   transcription: string;
  @IsOptional() @IsUUID()       client_id?: string;
  @IsOptional() @IsUUID()       project_id?: string;
  @IsOptional() @IsNumber() @Min(0) hourly_rate?: number;
  @IsOptional() @IsArray()      answers?: Array<{ q: string; a: string }>;
}

export class CreateReportDto {
  @IsString()                   transcription: string;
  @IsOptional() @IsUUID()       client_id?: string;
  @IsOptional() @IsUUID()       project_id?: string;
  @IsOptional() @IsNumber()     hourly_rate?: number;
  @IsOptional() @IsString()     ai_summary?: string;
  @IsOptional() @IsString()     ai_scope?: string;
  @IsOptional() @IsArray()      ai_deliverables?: string[];
  @IsOptional() @IsString()     ai_complexity?: string;
  @IsOptional() @IsString()     ai_complexity_reason?: string;
  @IsOptional() @IsNumber()     estimated_hours?: number;
  @IsOptional() @IsArray()      work_sections?: object[];
  @IsOptional() @IsNumber()     estimated_cost?: number;
  @IsOptional()                 full_analysis?: object;
}

export class UpdateReportDto extends PartialType(CreateReportDto) {}
