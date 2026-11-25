import { Module } from '@nestjs/common';
import { TemplatesController } from './templates.controller';
import { TemplatesService } from './templates.service';
import { SupabaseService } from '../../common/supabase.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';

@Module({
  controllers: [TemplatesController],
  providers: [TemplatesService, SupabaseService, SupabaseAdminProvider],
  exports: [TemplatesService],
})
export class TemplatesModule {}
