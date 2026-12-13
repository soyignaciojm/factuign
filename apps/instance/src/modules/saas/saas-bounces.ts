/** Lo que se saca de un aviso de «correo no entregado» (DSN) que vuelve al buzón del remitente. */
export interface Bounce { to: string; reason: string; permanent: boolean }

const ADDR = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

/** ¿Parece un aviso de entrega fallida? Se mira remitente y asunto, sin fiarse de uno solo. */
export function looksLikeBounce(from: string, subject: string): boolean {
  const f = String(from ?? '').toLowerCase(), s = String(subject ?? '').toLowerCase();
  return /mailer-daemon|postmaster/.test(f) || /delivery status notification|undeliver|delivery (has )?failed|returned mail|mail delivery (failed|subsystem)|no se ha podido entregar|failure notice/.test(s);
}

/**
 * Lee el destinatario que falló y el motivo. Devuelve null si no es un fallo (p. ej. un aviso de retraso)
 * o no se reconoce el destinatario: nunca se adivina.
 */
export function parseBounce(text: string): Bounce | null {
  const t = String(text ?? '');
  const action = /^Action:\s*(\w+)/im.exec(t)?.[1]?.toLowerCase();
  if (action && action !== 'failed') return null; // «delayed», «delivered», «relayed»: no es un rebote
  const final = /^(?:Final|Original)-Recipient:\s*rfc822;\s*(\S+)/im.exec(t)?.[1]
    ?? /wasn't delivered to\s+(\S+@\S+)/i.exec(t)?.[1]
    ?? /could not be delivered to[:\s]+(\S+@\S+)/i.exec(t)?.[1];
  const to = ADDR.exec(String(final ?? ''))?.[0]?.toLowerCase();
  if (!to) return null;
  const status = /^Status:\s*([245]\.\d+\.\d+)/im.exec(t)?.[1] ?? '';
  if (status.startsWith('2')) return null;
  const diag = /^Diagnostic-Code:\s*(?:smtp;\s*)?([^\n]+)/im.exec(t)?.[1]?.trim() ?? '';
  const noUser = /5\.1\.[1-3]|NoSuchUser|does not exist|user unknown|no such user|address not found|recipient address rejected/i.test(`${status} ${t.slice(0, 1500)}`);
  const full = /5\.2\.2|mailbox (is )?full|over quota/i.test(`${status} ${diag}`);
  const reason = noUser ? 'La dirección no existe.' : full ? 'El buzón del destinatario está lleno.' : (diag.slice(0, 160) || 'El servidor de destino lo ha rechazado.');
  return { to, reason, permanent: !status || status.startsWith('5') };
}
