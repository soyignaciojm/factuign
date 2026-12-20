import { Module } from '@nestjs/common';
import { McpController } from './mcp.controller';
import { McpService } from './mcp.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';
import { ReportsModule } from '../reports/reports.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { AiKnowledgeModule } from '../ai-knowledge/ai-knowledge.module';
import { ProspectingModule } from '../prospecting/prospecting.module';

@Module({
  imports: [ReportsModule, WhatsappModule, AiKnowledgeModule, ProspectingModule],
  controllers: [McpController],
  providers: [McpService, SupabaseAdminProvider],
})
export class McpModule {}
