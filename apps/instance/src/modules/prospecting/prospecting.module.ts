import { Module } from '@nestjs/common';
import { ProspectingController } from './prospecting.controller';
import { ProspectingService } from './prospecting.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';
import { AdminConfigModule } from '../admin-config/admin-config.module';
import { SystemeModule } from '../systeme/systeme.module';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module';

/** Búsqueda y cualificación de negocios (Apify + reglas + IA) y hoja de ruta de visitas. Encendido con PROSPECTING=on. */
@Module({
  imports: [AdminConfigModule, SystemeModule, GoogleCalendarModule],
  controllers: [ProspectingController],
  providers: [ProspectingService, SupabaseAdminProvider],
})
export class ProspectingModule {}
