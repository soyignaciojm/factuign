import { phoneIn } from '../whatsapp-guard.util';

describe('teléfono escrito por la persona (chat de la web)', () => {
  it('reconoce móviles y fijos españoles e internacionales con +', () => {
    expect(phoneIn('mi número es 612 34 56 78')).toBe('612345678');
    expect(phoneIn('llámame al +34 612-345-678, gracias')).toBe('+34612345678');
    expect(phoneIn('0034 952 12 34 56')).toBe('+34952123456');
    expect(phoneIn('34612345678')).toBe('612345678');
    expect(phoneIn('+44 20 7946 0958')).toBe('+442079460958');
  });
  it('no confunde importes, años, NIF ni correos', () => {
    expect(phoneIn('tengo 15000 euros de presupuesto para 2027')).toBe('');
    expect(phoneIn('mi CIF es B12345678')).toBe('');
    expect(phoneIn('escríbeme a pepe612345678@correo.es')).toBe('');
    expect(phoneIn('facturamos 120000000€')).toBe('');
    expect(phoneIn('el martes a las 11')).toBe('');
    expect(phoneIn('')).toBe('');
  });
});
