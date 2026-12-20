import { Module } from '@nestjs/common';
import { ProspectingController, ProspectingPublicController } from './prospecting.controller';
import { SequenceService } from './sequence.service';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { EmailInboxModule } from '../email-inbox/email-inbox.module';
import { ProspectingService } from './prospecting.service';
import { ProspectingAssistantService } from './assistant.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';
import { AdminConfigModule } from '../admin-config/admin-config.module';
import { SystemeModule } from '../systeme/systeme.module';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module';

/** Búsqueda y cualificación de negocios (Apify + reglas + IA) y hoja de ruta de visitas. Viene encendido; PROSPECTING=off lo oculta. */
@Module({
  imports: [AdminConfigModule, SystemeModule, GoogleCalendarModule, WhatsappModule, EmailInboxModule],
  controllers: [ProspectingController, ProspectingPublicController],
  providers: [ProspectingService, SequenceService, ProspectingAssistantService, SupabaseAdminProvider],
  exports: [ProspectingService, SequenceService],
})
export class ProspectingModule {}
