import { replyAddress } from '../email-inbox.service';

const mail = (from: string, replyTo?: string) => ({
  from: { value: [{ address: from }] },
  ...(replyTo ? { replyTo: { value: [{ address: replyTo }] } } : {}),
});

describe('replyAddress: a quién va la respuesta de un correo', () => {
  it('sin «responder a», va al remitente', () => {
    expect(replyAddress(mail('Ana@Empresa.es'), false)).toBe('ana@empresa.es');
  });

  it('un formulario de la web (remitente desconocido) se responde a su «responder a»', () => {
    expect(replyAddress(mail('web@miweb.es', 'visitante@correo.com'), false)).toBe('visitante@correo.com');
  });

  it('si quien escribe es un cliente, nunca va a un «responder a» distinto', () => {
    expect(replyAddress(mail('cliente@empresa.es', 'otro@fuera.com'), true)).toBe('cliente@empresa.es');
  });

  it('un «responder a» igual al remitente no cambia nada', () => {
    expect(replyAddress(mail('cliente@empresa.es', 'CLIENTE@empresa.es'), true)).toBe('cliente@empresa.es');
  });

  it('sin direcciones devuelve vacío', () => {
    expect(replyAddress({}, false)).toBe('');
  });
});
