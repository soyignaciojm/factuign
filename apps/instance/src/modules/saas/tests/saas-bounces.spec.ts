import { looksLikeBounce, parseBounce } from '../saas-bounces';

const GOOGLE = `** Address not found ** Your message wasn't delivered to hola@ejemplo.es because the address couldn't be found, or is unable to receive mail.
The response was: The email account that you tried to reach does not exist.

Reporting-MTA: dns; googlemail.com
Arrival-Date: Sun, 13 Dec 2026 01:08:31 -0800 (PST)
Final-Recipient: rfc822; Hola@Ejemplo.es
Action: failed
Status: 5.1.3
Diagnostic-Code: smtp; The email account that you tried to reach does not exist.`;

describe('avisos de correo no entregado', () => {
  it('reconoce un aviso por el remitente o por el asunto', () => {
    expect(looksLikeBounce('mailer-daemon@googlemail.com', 'Delivery Status Notification (Failure)')).toBe(true);
    expect(looksLikeBounce('alguien@ejemplo.es', 'Undelivered Mail Returned to Sender')).toBe(true);
    expect(looksLikeBounce('ana@ejemplo.es', 'Re: mi instalación')).toBe(false);
  });

  it('saca el destinatario (en minúsculas) y dice que la dirección no existe', () => {
    expect(parseBounce(GOOGLE)).toEqual({ to: 'hola@ejemplo.es', reason: 'La dirección no existe.', permanent: true });
  });

  it('un aviso de retraso o de entrega correcta no es un rebote', () => {
    expect(parseBounce(GOOGLE.replace('Action: failed', 'Action: delayed').replace('5.1.3', '4.4.1'))).toBeNull();
    expect(parseBounce('Final-Recipient: rfc822; a@b.es\nAction: delivered\nStatus: 2.0.0')).toBeNull();
  });

  it('buzón lleno y otros rechazos llevan su motivo', () => {
    expect(parseBounce('Final-Recipient: rfc822; a@b.es\nAction: failed\nStatus: 5.2.2\nDiagnostic-Code: smtp; 552 mailbox full')?.reason).toBe('El buzón del destinatario está lleno.');
    expect(parseBounce('Final-Recipient: rfc822; a@b.es\nAction: failed\nStatus: 5.7.1\nDiagnostic-Code: smtp; 550 blocked by policy')?.reason).toBe('550 blocked by policy');
  });

  it('sin destinatario reconocible no se adivina nada', () => {
    expect(parseBounce('Tu mensaje no se pudo entregar.')).toBeNull();
  });
});
