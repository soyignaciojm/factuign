/// <reference types="vite/client" />
import { createClient } from '@supabase/supabase-js';

declare global {
  interface Window { __APP_CONFIG__?: { supabaseUrl?: string; supabaseAnonKey?: string } }
}

// La instalación sirve /app-config.js con sus datos; en desarrollo se usan las variables de Vite.
const runtime = window.__APP_CONFIG__ ?? {};
const url = runtime.supabaseUrl || (import.meta.env.VITE_SUPABASE_URL as string);
const key = runtime.supabaseAnonKey || (import.meta.env.VITE_SUPABASE_ANON_KEY as string);

if (!url || !key) {
  throw new Error('Falta la configuración de Supabase (app-config.js o VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)');
}

export const supabase = createClient(url, key);
