import { withIntro } from '../whatsapp-guard.util';

describe('withIntro', () => {
  const I = 'Entiendo que escribes por el correo que te enviamos.';
  it('la coloca antes de la última pregunta', () => {
    expect(withIntro('Soy el asistente de Ignacio 👋 ¿Me dices tu nombre?', I)).toBe(`Soy el asistente de Ignacio 👋 ${I} ¿Me dices tu nombre?`);
    expect(withIntro('Hola, Armando. ¿Qué pasa cuando os escriben fuera de horario?', I)).toBe(`Hola, Armando. ${I} ¿Qué pasa cuando os escriben fuera de horario?`);
  });
  it('va delante si la pregunta está en medio de una frase o no hay pregunta', () => {
    expect(withIntro('Si escribes de la clínica, ¿qué pasa ahora?', I)).toBe(`${I} Si escribes de la clínica, ¿qué pasa ahora?`);
    expect(withIntro('Gracias, tomo nota.', I)).toBe(`${I} Gracias, tomo nota.`);
  });
  it('va detrás del saludo cuando lo hay', () => {
    expect(withIntro('¡Hola! Soy el asistente de Ignacio, ¿me dices tu nombre?', I)).toBe(`¡Hola! ${I} Soy el asistente de Ignacio, ¿me dices tu nombre?`);
    expect(withIntro('Hola, Armando. ¿Qué pasa cuando os escriben fuera de horario?', I)).toBe(`Hola, Armando. ${I} ¿Qué pasa cuando os escriben fuera de horario?`);
  });
  it('no la repite ni toca nada sin frase', () => {
    const ya = 'Entiendo que escribes por el correo que te enviamos sobre las llamadas. ¿Me dices tu nombre?';
    expect(withIntro(ya, I)).toBe(ya);
    expect(withIntro('Hola. ¿Me dices tu nombre?', '')).toBe('Hola. ¿Me dices tu nombre?');
  });
});

import { mentionsPrice } from '../whatsapp-guard.util';
describe('mentionsPrice', () => {
  it('detecta precios y no confunde otras cifras', () => {
    for (const t of ['Wayp está desde 65 €/mes', 'son 190 euros de puesta en marcha', 'desde 82,50€']) expect(mentionsPrice(t)).toBe(true);
    for (const t of ['nos escriben 40 personas al día', 'te lo concreto enseguida', '']) expect(mentionsPrice(t)).toBe(false);
  });
});

import { askedPriceGuess } from '../whatsapp-guard.util';
describe('askedPriceGuess', () => {
  it('reconoce la pregunta previa al precio', () => {
    for (const t of ['Antes, por curiosidad: ¿cuánto crees que puede costar algo así?', '¿Cuánto dirías que vale una herramienta así?', '¿cuanto pensáis que cuesta al mes?']) expect(askedPriceGuess(t)).toBe(true);
    for (const t of ['¿Cuántas personas sois?', 'Cuesta 65 € al mes', '']) expect(askedPriceGuess(t)).toBe(false);
  });
});
