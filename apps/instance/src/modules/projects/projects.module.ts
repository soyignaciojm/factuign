import { Module } from '@nestjs/common';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';
import { TrainingAccessService } from './training-access.service';
import { SupabaseService } from '../../common/supabase.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';
import { SystemeModule } from '../systeme/systeme.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';

@Module({
  imports: [SystemeModule, WhatsappModule],
  controllers: [ProjectsController],
  providers: [ProjectsService, TrainingAccessService, SupabaseService, SupabaseAdminProvider],
})
export class ProjectsModule {}
