import { IsString, IsOptional, IsUUID, IsNumber, IsArray, IsEnum, IsIn, IsObject, ValidateNested, ValidateIf } from 'class-validator';
import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';

export class ProjectSectionDto {
  @IsOptional() @IsString() id?: string;
  @IsString()               name: string;
  @IsOptional() @IsString() description?: string;
  @IsNumber()               amount: number;
  @IsOptional() @IsString() due_date?: string;
  @IsOptional() @IsString() start_time?: string;
  @IsOptional() @IsString() end_time?: string;
  @IsOptional() @IsString() status?: string;
}

export class CreateProjectDto {
  // En una formación propia no hay cliente: el campo puede venir vacío.
  @ValidateIf(o => !!o.client_id) @IsUUID() client_id?: string;
  @IsOptional() @IsIn(['client', 'training']) kind?: string;
  @IsOptional() @IsObject() training?: Record<string, unknown>;
  @IsString()               name: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsEnum(['draft','active','completed','cancelled']) status?: string;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ProjectSectionDto) sections?: ProjectSectionDto[];
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() start_date?: string;
  @IsOptional() @IsString() end_date?: string;
}
export class UpdateProjectDto extends PartialType(CreateProjectDto) {}
