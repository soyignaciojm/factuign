import { Module } from '@nestjs/common';
import { ClientsController } from './clients.controller';
import { ClientsService } from './clients.service';
import { SupabaseService } from '../../common/supabase.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';

@Module({
  controllers: [ClientsController],
  providers: [ClientsService, SupabaseService, SupabaseAdminProvider],
  exports: [ClientsService],
})
export class ClientsModule {}
