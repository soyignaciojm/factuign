import { Module } from '@nestjs/common';
import { ApiKeysController } from './api-keys.controller';
import { ApiKeysService } from './api-keys.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';

@Module({
  controllers: [ApiKeysController],
  providers: [ApiKeysService, SupabaseAdminProvider],
  exports: [ApiKeysService],
})
export class ApiKeysModule {}
