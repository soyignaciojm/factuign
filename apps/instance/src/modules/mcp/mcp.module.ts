import { Module } from '@nestjs/common';
import { McpController } from './mcp.controller';
import { McpService } from './mcp.service';
import { SupabaseAdminProvider } from '../../config/supabase.provider';
import { ReportsModule } from '../reports/reports.module';

@Module({
  imports: [ReportsModule],
  controllers: [McpController],
  providers: [McpService, SupabaseAdminProvider],
})
export class McpModule {}
