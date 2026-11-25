import { Module } from '@nestjs/common';
import { CrmTagsController } from './crm-tags.controller';
import { CrmTagsService } from './crm-tags.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';

@Module({
  controllers: [CrmTagsController],
  providers: [CrmTagsService, SupabaseAdminProvider],
  exports: [CrmTagsService],
})
export class CrmTagsModule {}
