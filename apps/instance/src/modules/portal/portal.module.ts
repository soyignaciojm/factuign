import { Module } from '@nestjs/common';
import { PortalController } from './portal.controller';
import { PortalService } from './portal.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';
import { PdfModule } from '../pdf/pdf.module';
import { ReportsModule } from '../reports/reports.module';
import { SupabaseService } from '../../common/supabase.service';

@Module({
  imports: [PdfModule, ReportsModule],
  controllers: [PortalController],
  providers: [PortalService, SupabaseAdminProvider],
})
export class PortalModule {}
