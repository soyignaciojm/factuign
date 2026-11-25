import { Module } from '@nestjs/common';
import { AiKnowledgeController } from './ai-knowledge.controller';
import { AiKnowledgeService } from './ai-knowledge.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';

@Module({
  controllers: [AiKnowledgeController],
  providers: [AiKnowledgeService, SupabaseAdminProvider],
  exports: [AiKnowledgeService],
})
export class AiKnowledgeModule {}
