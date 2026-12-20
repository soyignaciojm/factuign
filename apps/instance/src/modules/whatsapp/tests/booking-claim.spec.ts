import { falseBookingClaim } from '../whatsapp-guard.util';

describe('cita dada por hecha', () => {
  it.each([
    '¡Hola, Fernando! Te confirmo que tenemos agendada la demo gratuita de Wayp para mañana a las 12:00. ¿Hay algo más?',
    'Claro, Fernando. Te agendo la demo gratuita de Wayp para mañana a las 12:00. ¿A qué correo te envío el enlace?',
    'Ahora procederé a reservar la cita. Un momento, por favor.',
    'Perfecto, la videollamada queda reservada para el jueves.',
    'Tu cita está confirmada.',
    'Genial, Marcos. Entonces, agendaré la videollamada para mañana a las 10:00. Te llegará un enlace para unirte a la reunión por correo.',
  ])('la detecta: %s', t => expect(falseBookingClaim(t)).toBe(true));

  it.each([
    '¿Qué día y hora te vendría bien para la videollamada?',
    '¿Te parece bien a las 10:00 para la reunión? Si no, dime otra hora.',
    'Entiendo, Fernando. ¿A qué se dedica tu empresa?',
    'Wayp atiende el WhatsApp de tu empresa a cualquier hora y reparte las conversaciones entre tu equipo.',
    'Le paso a Ignacio el día y la hora que me has dicho y te lo confirma él por aquí lo antes posible.',
    '¿Ya tienes reservada una fecha para empezar el proyecto?',
  ])('no salta con: %s', t => expect(falseBookingClaim(t)).toBe(false));
});

import { discoveryMissing, offersCall } from '../whatsapp-guard.util';

describe('conocer el caso antes de proponer', () => {
  it('con una empresa falta todo lo que no ha contado, en orden', () => {
    const m = discoveryMissing({ kind: 'empresa_proyecto', need: 'Un agente que atienda pedidos', volume: 'Él y su mujer' });
    expect(m.map(x => x.key)).toEqual(['business', 'tools', 'urgency', 'budget']);
  });
  it('«no lo sabe» cuenta como contestado', () => {
    expect(discoveryMissing({ kind: 'empresa_proyecto', business: 'a', need: 'b', tools: 'c', volume: 'd', urgency: 'e', budget: 'No lo sabe' })).toEqual([]);
  });
  it('a quien quiere formarse él, o aún no se sabe qué quiere, no se le aplica', () => {
    expect(discoveryMissing({ kind: 'persona_formacion' })).toEqual([]);
    expect(discoveryMissing({})).toEqual([]);
  });
  it('si ofrece videollamada, el caso tiene que estar completo aunque no esté clasificado como empresa', () => {
    expect(discoveryMissing({ kind: 'persona_formacion', need: 'x' }, true).map(x => x.key)).toEqual(['business', 'tools', 'volume', 'urgency', 'budget']);
  });
  it('reconoce una oferta de videollamada', () => {
    expect(offersCall('¿Te gustaría agendar una videollamada de 30 minutos con Ignacio?')).toBe(true);
    expect(offersCall('Si te interesa, puedo enseñarte una demo gratuita.')).toBe(true);
    expect(offersCall('Entiendo, Armando. ¿Qué herramientas usáis ahora mismo?')).toBe(false);
  });
});
