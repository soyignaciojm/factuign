import { Module } from '@nestjs/common';
import { CompanyController } from './company.controller';
import { CompanyService } from './company.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';

@Module({ controllers: [CompanyController], providers: [CompanyService, SupabaseAdminProvider] })
export class CompanyModule {}
