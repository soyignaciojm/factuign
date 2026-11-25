import { Module, forwardRef } from '@nestjs/common';
import { AgentFollowupsController } from './agent-followups.controller';
import { AgentFollowupsService } from './agent-followups.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';
import { WhatsappModule } from '../whatsapp/whatsapp.module';

@Module({
  imports: [forwardRef(() => WhatsappModule)],
  controllers: [AgentFollowupsController],
  providers: [AgentFollowupsService, SupabaseAdminProvider],
  exports: [AgentFollowupsService],
})
export class AgentFollowupsModule {}
