import { Module } from '@nestjs/common';
import { ClientsController } from './clients.controller';
import { ClientsService } from './clients.service';
import { ClientSummaryService } from './client-summary.service';
import { SupabaseService } from '../../common/supabase.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';

@Module({
  controllers: [ClientsController],
  providers: [ClientsService, ClientSummaryService, SupabaseService, SupabaseAdminProvider],
  exports: [ClientsService, ClientSummaryService],
})
export class ClientsModule {}
