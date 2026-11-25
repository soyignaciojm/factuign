import { Module } from '@nestjs/common';
import { PdfService } from './pdf.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';

@Module({ providers: [PdfService, SupabaseAdminProvider], exports: [PdfService] })
export class PdfModule {}
