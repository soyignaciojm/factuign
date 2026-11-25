import { Module } from '@nestjs/common';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { ReportPdfService } from './report-pdf.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';
import { SupabaseService } from '../../common/supabase.service';

@Module({
  controllers: [ReportsController],
  providers: [ReportsService, ReportPdfService, SupabaseAdminProvider, SupabaseService],
  exports: [ReportPdfService, ReportsService],
})
export class ReportsModule {}
