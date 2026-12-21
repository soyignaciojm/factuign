/** Cabeceras que se piden al buzón para saber si un correo lo ha mandado una máquina. */
export const AUTO_HEADERS = ['auto-submitted', 'x-autoreply', 'x-autorespond', 'x-autoresponder', 'precedence'];

/**
 * ¿Es una respuesta automática («hemos recibido tu mensaje», «estoy de vacaciones»)? Manda la marca que ponen los
 * programas de correo; el asunto solo cuenta si empieza como lo hacen esos avisos (quien contesta a mano lleva «Re:»).
 */
export function isAutoReply(headers: string, subject: string): boolean {
  const h = String(headers ?? '').replace(/\r?\n[ \t]+/g, ' ');
  const val = (k: string) => (new RegExp(`^${k}:[ \\t]*(.*)$`, 'im').exec(h)?.[1] ?? '').trim().toLowerCase();
  const auto = val('auto-submitted');
  if (auto && !/^no\b/.test(auto)) return true;
  if (/^x-auto(reply|respond|responder):[ \t]*(?!no\b)\S/im.test(h)) return true;
  if (/bulk|junk|auto_reply/.test(val('precedence'))) return true;
  return /^\s*(respuesta autom[aá]tica|autom[aá]tico:|automatic reply|auto(matic)?[- ]?(reply|respuesta|response)|out of (the )?office|fuera de (la )?oficina|ausente de la oficina|hemos recibido (tu|su) (mensaje|correo|consulta|solicitud|email))/i.test(String(subject ?? ''));
}
