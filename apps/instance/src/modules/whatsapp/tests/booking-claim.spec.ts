import { falseBookingClaim } from '../whatsapp-guard.util';

describe('cita dada por hecha', () => {
  it.each([
    '¡Hola, Fernando! Te confirmo que tenemos agendada la demo gratuita de Wayp para mañana a las 12:00. ¿Hay algo más?',
    'Claro, Fernando. Te agendo la demo gratuita de Wayp para mañana a las 12:00. ¿A qué correo te envío el enlace?',
    'Ahora procederé a reservar la cita. Un momento, por favor.',
    'Perfecto, la videollamada queda reservada para el jueves.',
    'Tu cita está confirmada.',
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
