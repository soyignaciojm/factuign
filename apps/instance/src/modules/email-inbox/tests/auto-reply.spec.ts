import { isAutoReply } from '../auto-reply.util';

describe('respuestas automáticas', () => {
  it('manda la marca del programa de correo', () => {
    expect(isAutoReply('Precedence: bulk\r\nAuto-Submitted: auto-replied\r\n\r\n', 'Re: Una idea')).toBe(true);
    expect(isAutoReply('X-Autoreply: yes\r\n', 'Re: Una idea')).toBe(true);
    expect(isAutoReply('Auto-Submitted: no\r\n', 'Re: Una idea')).toBe(false);
  });
  it('sin marca, solo si el asunto empieza como un aviso', () => {
    expect(isAutoReply('', 'Respuesta automática: Una idea')).toBe(true);
    expect(isAutoReply('', 'Hemos recibido tu mensaje - Clínica Sol')).toBe(true);
    expect(isAutoReply('', 'Re: Una idea para los presupuestos')).toBe(false);
    expect(isAutoReply('', 'Re: ¿una respuesta automática para mi clínica?')).toBe(false);
    expect(isAutoReply('', 'Automatizaciones para mi negocio')).toBe(false);
    expect(isAutoReply(undefined as any, undefined as any)).toBe(false);
  });
});
