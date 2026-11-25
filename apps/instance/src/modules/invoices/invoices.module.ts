import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { InvoicesController } from './invoices.controller';
import { InvoicesService } from './invoices.service';
import { SupabaseService } from '../../common/supabase.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';
import { PdfModule } from '../pdf/pdf.module';

@Module({
  imports: [PdfModule, ConfigModule],
  controllers: [InvoicesController],
  providers: [InvoicesService, SupabaseService, SupabaseAdminProvider],
  exports: [InvoicesService],
})
export class InvoicesModule {}
