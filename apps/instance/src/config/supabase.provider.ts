import { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_CLIENT = 'SUPABASE_CLIENT';
export const SUPABASE_ADMIN = 'SUPABASE_ADMIN';

export const SupabaseClientProvider: Provider = {
  provide: SUPABASE_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService) =>
    createClient(config.get('SUPABASE_URL')!, config.get('SUPABASE_ANON_KEY')!),
};

// Service-role client — backend only, never exposed to frontend
export const SupabaseAdminProvider: Provider = {
  provide: SUPABASE_ADMIN,
  inject: [ConfigService],
  useFactory: (config: ConfigService) =>
    createClient(config.get('SUPABASE_URL')!, config.get('SUPABASE_SERVICE_KEY')!, {
      auth: { autoRefreshToken: false, persistSession: false },
    }),
};
