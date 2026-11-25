import { Module } from '@nestjs/common';
import { SystemeController } from './systeme.controller';
import { SystemeService } from './systeme.service';
import { SystemeMcpService } from './systeme-mcp.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';

@Module({
  controllers: [SystemeController],
  providers: [SystemeService, SystemeMcpService, SupabaseAdminProvider],
  exports: [SystemeMcpService],
})
export class SystemeModule {}
