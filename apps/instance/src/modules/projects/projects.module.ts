import { Module } from '@nestjs/common';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';
import { SupabaseService } from '../../common/supabase.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';

@Module({ controllers: [ProjectsController], providers: [ProjectsService, SupabaseService, SupabaseAdminProvider] })
export class ProjectsModule {}
