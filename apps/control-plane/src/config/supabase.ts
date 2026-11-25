import { createClient } from '@supabase/supabase-js';
import { ConfigService } from '@nestjs/config';
import { Provider } from '@nestjs/common';

export const CP_SUPABASE = 'CP_SUPABASE';

export const CpSupabaseProvider: Provider = {
  provide: CP_SUPABASE,
  inject: [ConfigService],
  useFactory: (c: ConfigService) =>
    createClient(c.get('SUPABASE_URL')!, c.get('SUPABASE_SERVICE_KEY')!, {
      auth: { autoRefreshToken: false, persistSession: false },
    }),
};
