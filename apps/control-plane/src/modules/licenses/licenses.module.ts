import { Module } from '@nestjs/common';
import { LicensesController } from './licenses.controller';
import { LicensesService } from './licenses.service';
import { CpSupabaseProvider } from '../../config/supabase';

@Module({
  controllers: [LicensesController],
  providers: [LicensesService, CpSupabaseProvider],
  exports: [LicensesService],
})
export class LicensesModule {}
