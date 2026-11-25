import { randomBytes, createHash } from 'crypto';

export const API_KEY_PREFIX = 'factuign_live_';

export const AVAILABLE_SCOPES = [
  'contacts:read', 'contacts:write', 'conversations:read',
  'messages:read', 'messages:send',
] as const;
export type ApiScope = (typeof AVAILABLE_SCOPES)[number];

/** Genera una nueva API key en claro (solo se muestra una vez) + su hash + su prefijo de display. */
export function generateApiKey(): { plaintext: string; hash: string; prefix: string } {
  const raw = randomBytes(32).toString('base64url');
  const plaintext = `${API_KEY_PREFIX}${raw}`;
  const hash = hashApiKey(plaintext);
  const prefix = plaintext.slice(0, API_KEY_PREFIX.length + 8);
  return { plaintext, hash, prefix };
}

export function hashApiKey(plaintext: string): string {
  return createHash('sha256').update(plaintext).digest('hex');
}

export function normalizeScopes(scopes: string[]): ApiScope[] {
  return scopes.filter((s): s is ApiScope => (AVAILABLE_SCOPES as readonly string[]).includes(s));
}

export function hasScope(granted: string[], required: string): boolean {
  return granted.includes(required);
}
