import { buildTranscript, googleProblem, meetCode, pickClient } from '../meet-transcripts.util';

describe('transcripciones de Meet', () => {
  it('saca el código de la reunión de un enlace o del propio código', () => {
    expect(meetCode('https://meet.google.com/abc-mnop-xyz?authuser=0')).toBe('abc-mnop-xyz');
    expect(meetCode('ABC-MNOP-XYZ')).toBe('abc-mnop-xyz');
    expect(meetCode('https://zoom.us/j/123')).toBeNull();
    expect(meetCode(null)).toBeNull();
  });

  it('monta el texto en orden, con nombres y juntando frases seguidas de la misma persona', () => {
    const parts = [
      { name: 'p/1', signedinUser: { displayName: 'Ignacio' } },
      { name: 'p/2', anonymousUser: { displayName: 'Laura' } },
    ];
    const text = buildTranscript([
      { participant: 'p/2', text: 'Somos doce.', startTime: '2026-12-10T10:00:05Z' },
      { participant: 'p/1', text: 'Hola,  buenos días.', startTime: '2026-12-10T10:00:00Z' },
      { participant: 'p/1', text: '¿Cuántos sois?', startTime: '2026-12-10T10:00:02Z' },
      { participant: 'p/9', text: 'Yo escucho.', startTime: '2026-12-10T10:00:09Z' },
      { participant: 'p/1', text: '   ', startTime: '2026-12-10T10:00:10Z' },
    ], parts);
    expect(text).toBe('Ignacio: Hola, buenos días. ¿Cuántos sois?\nLaura: Somos doce.\nParticipante: Yo escucho.');
  });

  it('solo asocia cliente si hay exactamente uno posible', () => {
    expect(pickClient(['a', 'a', null])).toBe('a');
    expect(pickClient(['a', 'b'])).toBeNull();
    expect(pickClient([null, undefined])).toBeNull();
  });

  it('distingue por qué Google no deja leer', () => {
    expect(googleProblem({ response: { status: 403, data: { error: { message: 'Request had insufficient authentication scopes.', details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }] } } } })).toBe('reconnect');
    expect(googleProblem({ response: { status: 403, data: { error: { message: 'Google Meet API has not been used in project 1 before or it is disabled.' } } } })).toBe('enable_api');
    expect(googleProblem({ message: 'invalid_grant' })).toBe('reconnect');
    expect(googleProblem({ response: { status: 500, data: {} }, message: 'boom' })).toBe('error');
  });
});
