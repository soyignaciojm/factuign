import { Module } from '@nestjs/common';
import { AdminConfigController } from './admin-config.controller';
import { AdminConfigService } from './admin-config.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';
import { SystemeModule } from '../systeme/systeme.module';

@Module({
  imports: [SystemeModule],
  controllers: [AdminConfigController],
  providers: [AdminConfigService, SupabaseAdminProvider],
  exports: [AdminConfigService],
})
export class AdminConfigModule {}
