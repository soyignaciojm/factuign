import { SystemeModule } from '../systeme/systeme.module';
import { Module, forwardRef } from '@nestjs/common';
import { WhatsappController } from './whatsapp.controller';
import { WhatsappService } from './whatsapp.service';
import { WhatsappInboxController } from './whatsapp-inbox.controller';
import { WhatsappInboxService } from './whatsapp-inbox.service';
import { YCloudProviderService } from './ycloud-provider.service';
import { WhatsappLinksService } from './whatsapp-links.service';
import { WhatsappLinksController, WhatsappLinksPublicController } from './whatsapp-links.controller';
import { WebchatService } from './webchat.service';
import { WebchatAdminController, WebchatPublicController } from './webchat.controller';
import { SupabaseService } from '../../common/supabase.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';
import { PdfModule } from '../pdf/pdf.module';
import { AiKnowledgeModule } from '../ai-knowledge/ai-knowledge.module';
import { ClientsModule } from '../clients/clients.module';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module';
import { AgentFollowupsModule } from '../agent-followups/agent-followups.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { CampaignsService } from './campaigns.service';
import { CampaignsController, CampaignsHookController } from './campaigns.controller';
import { AgentLabController } from './agent-lab.controller';
import { AgentLabService } from './agent-lab.service';
import { AgentRulesController } from './agent-rules.controller';
import { AgentSetupController } from './agent-setup.controller';
import { AgentSetupService } from './agent-setup.service';

@Module({
  imports: [PdfModule, AiKnowledgeModule, ClientsModule, SystemeModule, InvoicesModule, forwardRef(() => GoogleCalendarModule), forwardRef(() => AgentFollowupsModule)],
  controllers: [WhatsappController, WhatsappInboxController, WhatsappLinksController, WhatsappLinksPublicController, WebchatAdminController, WebchatPublicController, CampaignsController, CampaignsHookController, AgentLabController, AgentRulesController, AgentSetupController],
  providers: [WhatsappService, WhatsappInboxService, YCloudProviderService, WhatsappLinksService, WebchatService, CampaignsService, SupabaseService, SupabaseAdminProvider, AgentLabService, AgentSetupService],
  exports: [WhatsappService, WhatsappInboxService, YCloudProviderService, CampaignsService, WhatsappLinksService],
})
export class WhatsappModule {}
