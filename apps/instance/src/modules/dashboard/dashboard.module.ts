import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';

@Module({ controllers: [DashboardController], providers: [DashboardService, SupabaseAdminProvider] })
export class DashboardModule {}
