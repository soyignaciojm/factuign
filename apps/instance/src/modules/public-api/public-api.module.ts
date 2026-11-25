import { Module } from '@nestjs/common';
import { PublicApiController } from './public-api.controller';
import { ApiKeyGuard } from './api-key.guard';
import { SupabaseAdminProvider } from '../../config/supabase.provider';
import { ClientsModule } from '../clients/clients.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';

@Module({
  imports: [ClientsModule, WhatsappModule],
  controllers: [PublicApiController],
  providers: [ApiKeyGuard, SupabaseAdminProvider],
})
export class PublicApiModule {}
