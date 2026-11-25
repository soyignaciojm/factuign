import { Module, forwardRef } from '@nestjs/common';
import { GoogleCalendarController } from './google-calendar.controller';
import { GoogleOAuthService } from './google-oauth.service';
import { GoogleCalendarService } from './google-calendar.service';
import { AppointmentsService } from './appointments.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';
import { WhatsappModule } from '../whatsapp/whatsapp.module';

@Module({
  imports: [forwardRef(() => WhatsappModule)],
  controllers: [GoogleCalendarController],
  providers: [GoogleOAuthService, GoogleCalendarService, AppointmentsService, SupabaseAdminProvider],
  exports: [AppointmentsService, GoogleCalendarService, GoogleOAuthService],
})
export class GoogleCalendarModule {}
