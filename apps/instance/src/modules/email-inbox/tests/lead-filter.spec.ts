import { interestVerdict } from '../lead-filter.util';
import { channelOf } from '../../costs/costs.util';

describe('interestVerdict: ¿borrador automático para quien no es cliente?', () => {
  it('pide información → sí', () => {
    expect(interestVerdict('{"asks": true, "reason": "pide precio de la formación"}')).toEqual({ asks: true, reason: 'pide precio de la formación' });
  });
  it('aviso de un pedido → no', () => {
    expect(interestVerdict('{"asks": false, "reason": "aviso de envío de una tienda"}').asks).toBe(false);
  });
  it('acepta el JSON rodeado de texto', () => {
    expect(interestVerdict('Aquí tienes: {"asks": true, "reason": "quiere una demo"} ').asks).toBe(true);
  });
  it('respuesta rota o vacía → no hay borrador', () => {
    expect(interestVerdict('no sé').asks).toBe(false);
    expect(interestVerdict('').asks).toBe(false);
    expect(interestVerdict(undefined).asks).toBe(false);
  });
  it('solo vale un sí claro', () => {
    expect(interestVerdict('{"asks": "quizá"}').asks).toBe(false);
    expect(interestVerdict('{"asks": 1}').asks).toBe(false);
  });
  it('el motivo no pasa de 160 caracteres', () => {
    expect(interestVerdict(JSON.stringify({ asks: false, reason: 'x'.repeat(500) })).reason.length).toBe(160);
  });
  it('su coste cuenta en el canal de correos', () => {
    expect(channelOf({ source: 'ai', kind: 'correo_filtro', conversation_id: null }, new Set())).toBe('correos');
  });
});
