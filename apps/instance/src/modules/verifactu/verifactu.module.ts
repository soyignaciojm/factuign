import { Module } from '@nestjs/common';
import { VerifactuController } from './verifactu.controller';
import { VerifactuService } from './verifactu.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';

@Module({
  controllers: [VerifactuController],
  providers: [VerifactuService, SupabaseAdminProvider],
  exports: [VerifactuService],
})
export class VerifactuModule {}
