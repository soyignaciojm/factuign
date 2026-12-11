/** Piezas sin efectos del traslado de transcripciones de Google Meet a los informes de reunión. */

/** Código de una reunión de Meet («abc-mnop-xyz») a partir de su enlace o del propio código. */
export function meetCode(link: unknown): string | null {
  const m = /([a-z]{3,4}-[a-z]{4}-[a-z]{3,4})/i.exec(String(link ?? ''));
  return m ? m[1].toLowerCase() : null;
}

export interface MeetEntry { participant?: string; text?: string; startTime?: string }
export interface MeetParticipant { name?: string; signedinUser?: { displayName?: string }; anonymousUser?: { displayName?: string }; phoneUser?: { displayName?: string } }

export const participantName = (p: MeetParticipant | undefined): string =>
  (p?.signedinUser?.displayName || p?.anonymousUser?.displayName || p?.phoneUser?.displayName || '').trim();

/**
 * Texto de la reunión como «Nombre: lo que dijo», en orden. Las frases seguidas de la misma persona
 * se juntan en un párrafo. Quien no tiene nombre sale como «Participante».
 */
export function buildTranscript(entries: MeetEntry[], participants: MeetParticipant[]): string {
  const names = new Map<string, string>();
  for (const p of participants) if (p.name) names.set(p.name, participantName(p));
  const sorted = [...entries].filter(e => String(e.text ?? '').trim())
    .sort((a, b) => String(a.startTime ?? '').localeCompare(String(b.startTime ?? '')));
  const lines: string[] = [];
  let last = '';
  for (const e of sorted) {
    const who = names.get(String(e.participant ?? '')) || 'Participante';
    const text = String(e.text).replace(/\s+/g, ' ').trim();
    if (who === last && lines.length) lines[lines.length - 1] += ` ${text}`;
    else lines.push(`${who}: ${text}`);
    last = who;
  }
  return lines.join('\n');
}

/**
 * De los clientes posibles, el cliente de la reunión: solo si hay exactamente uno.
 * Con ninguno o con varios no se elige (el informe queda sin asociar).
 */
export function pickClient(ids: Array<string | null | undefined>): string | null {
  const uniq = [...new Set(ids.filter((x): x is string => !!x))];
  return uniq.length === 1 ? uniq[0] : null;
}

/** Por qué Google no deja leer las reuniones, para decirlo en pantalla. */
export function googleProblem(e: any): 'reconnect' | 'enable_api' | 'error' {
  const body = e?.response?.data ?? {};
  const text = JSON.stringify(body) + ' ' + String(e?.message ?? '');
  if (/SERVICE_DISABLED|has not been used in project|it is disabled/i.test(text)) return 'enable_api';
  if (/invalid_grant|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient authentication scopes|insufficientPermissions|invalid_scope|unauthorized_client/i.test(text)) return 'reconnect';
  const status = e?.response?.status ?? e?.code;
  if (status === 401) return 'reconnect';
  return 'error';
}
