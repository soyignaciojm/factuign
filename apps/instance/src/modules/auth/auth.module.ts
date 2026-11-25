import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SupabaseAuthGuard } from './guards/supabase-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { SupabaseClientProvider, SupabaseAdminProvider } from '../../config/supabase.provider';

@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    SupabaseClientProvider,
    SupabaseAdminProvider,
    // Apply auth globally
    { provide: APP_GUARD, useClass: SupabaseAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [AuthService],
})
export class AuthModule {}
