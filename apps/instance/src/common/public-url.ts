/**
 * Cuando el servidor habla con Supabase por una red interna (http://gw:8000), las
 * direcciones firmadas que devuelve Storage llevan ese nombre interno. Esta función
 * las cambia por la dirección pública (SUPABASE_PUBLIC_URL) para que sirvan fuera.
 * Sin SUPABASE_PUBLIC_URL devuelve la dirección tal cual.
 */
export function publicStorageUrl(url: string | null | undefined): string {
  if (!url) return '';
  const internal = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const external = (process.env.SUPABASE_PUBLIC_URL || '').replace(/\/+$/, '');
  if (!internal || !external || internal === external) return url;
  return url.startsWith(internal) ? external + url.slice(internal.length) : url;
}
