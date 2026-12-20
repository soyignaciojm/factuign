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

import { alreadyAsked } from '../whatsapp-guard.util';
import { toResponsesBody, fromResponsesData, needsResponses } from '../agent-openai.util';

describe('alreadyAsked', () => {
  it('reconoce la pregunta del volumen ya hecha', () => {
    expect(alreadyAsked('Perfecto. ¿Cuántas personas lo atendéis y cuántos mensajes os entran al día?', 'volume')).toBe(true);
  });
  it('no confunde otra pregunta ni una frase sin pregunta', () => {
    expect(alreadyAsked('¿Me dices tu nombre?', 'volume')).toBe(false);
    expect(alreadyAsked('Sois dos personas al día.', 'volume')).toBe(false);
    expect(alreadyAsked('', 'tools')).toBe(false);
  });
});

describe('traductor de /v1/responses', () => {
  it('traduce la pregunta', () => {
    const b: any = toResponsesBody({ model: 'm', messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }],
      tools: [{ type: 'function', function: { name: 'f', description: 'd', parameters: { type: 'object' } } }],
      tool_choice: { type: 'function', function: { name: 'f' } }, max_completion_tokens: 900, reasoning_effort: 'low' });
    expect(b.input).toEqual([{ role: 'developer', content: 's' }, { role: 'user', content: 'u' }]);
    expect(b.tools[0]).toEqual({ type: 'function', name: 'f', description: 'd', parameters: { type: 'object' } });
    expect(b.tool_choice).toEqual({ type: 'function', name: 'f' });
    expect(b.max_output_tokens).toBe(900);
    expect(b.reasoning).toEqual({ effort: 'low' });
    expect(b.store).toBe(false);
  });
  it('traduce la respuesta con texto y funciones', () => {
    const r = fromResponsesData({ model: 'm', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: 'Hola' }] },
      { type: 'function_call', call_id: 'c1', name: 'f', arguments: '{"a":1}' }],
      usage: { input_tokens: 10, output_tokens: 5, input_tokens_details: { cached_tokens: 4 }, output_tokens_details: { reasoning_tokens: 2 } } });
    expect(r.choices[0].message.content).toBe('Hola');
    expect(r.choices[0].message.tool_calls[0].function).toEqual({ name: 'f', arguments: '{"a":1}' });
    expect(r.usage.prompt_tokens).toBe(10);
    expect(r.usage.prompt_tokens_details.cached_tokens).toBe(4);
  });
  it('reconoce el error que pide la otra vía', () => {
    expect(needsResponses({ response: { data: { error: { message: 'To use function tools, use /v1/responses or set…' } } } })).toBe(true);
    expect(needsResponses({ response: { data: { error: { message: 'Rate limit' } } } })).toBe(false);
  });
});

import { noAnswer, saysDontKnow } from '../whatsapp-guard.util';
describe('noAnswer', () => {
  it('reconoce los «no lo sabe» del extractor', () => {
    for (const v of ['No lo sabe', 'no indicado', 'Desconocido', 'N/A', 'No especifica', 'Sin especificar']) expect(noAnswer(v)).toBe(true);
  });
  it('no descarta un dato de verdad', () => {
    for (const v of ['3 personas, 80 mensajes al día', 'No usan ningún programa, solo WhatsApp', 'Para enero']) expect(noAnswer(v)).toBe(false);
  });
  it('saysDontKnow', () => {
    expect(saysDontKnow('Pues ni idea, la verdad')).toBe(true);
    expect(saysDontKnow('Qué es OneWay')).toBe(false);
  });
});

import { falseBookingClaim } from '../whatsapp-guard.util';
describe('falseBookingClaim y «ahora»', () => {
  it('no confunde «ahora» con una hora de cita', () => {
    expect(falseBookingClaim('Ahora mismo no hay fecha confirmada para la próxima edición; te avisamos ahora que lo sabemos.')).toBe(false);
  });
  it('sigue cazando la cita dada por hecha', () => {
    expect(falseBookingClaim('Tu demo queda confirmada para el martes.')).toBe(true);
    expect(falseBookingClaim('Te confirmo la hora reservada.')).toBe(true);
  });
});

import { looksLikeBudget } from '../whatsapp-guard.util';
describe('looksLikeBudget', () => {
  it('acepta cantidades y el «no lo sabe»', () => {
    for (const v of ['200 euros', 'Unos 3.000 €', 'mil euros como mucho', 'No lo sabe', 'No lo quiere decir']) expect(looksLikeBudget(v)).toBe(true);
  });
  it('rechaza opiniones', () => {
    for (const v of ['Me parece caro', 'Poco', 'Ajustado']) expect(looksLikeBudget(v)).toBe(false);
  });
});

import { cleanNotes } from '../whatsapp-guard.util';
describe('cleanNotes', () => {
  it('quita el presupuesto sin cantidad y las líneas vacías de contenido', () => {
    expect(cleanNotes('Problema: Se les escapan mensajes.\nPresupuesto: No lo sabe.\nUrgencia: No indicado\nObjeciones: Le parece caro.\nOtros: -'))
      .toBe('Problema: Se les escapan mensajes.\nObjeciones: Le parece caro.');
  });
  it('deja el presupuesto con cantidad', () => {
    expect(cleanNotes('Presupuesto: 200 euros.\nHa probado: No usan ningún programa.')).toBe('Presupuesto: 200 euros.\nHa probado: No usan ningún programa.');
  });
});
