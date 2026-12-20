import { callCaseMissing, knowOfAll } from '../agent-call-cases';
import { BUSINESS_DEFAULTS, normalizeBusiness } from '../../../common/business-profile';
import { discoveryMissing } from '../whatsapp-guard.util';
import { campaignCase } from '../whatsapp-inbox.service';

const [visita, proyecto] = normalizeBusiness({ call_cases: [
  { label: 'Visita para medir', when: 'particular que quiere reformar su baño', know: ['need', 'urgency'] },
  { label: 'Demostración', when: 'empresa que quiere una demo de Agenda en línea', know: ['business', 'need', 'tools'] },
] }).call_cases;

describe('casos de cita', () => {
  it('el presupuesto se da por visto si ya se preguntó', () => {
    const c = BUSINESS_DEFAULTS.call_cases[0];
    const args = { company: 'a', need: 'b', people: '10', deadline: 'enero' };
    expect(callCaseMissing(c, args, { tools: 'c' }, false)).toEqual(['qué presupuesto aproximado maneja (pregúntalo una sola vez)']);
    expect(callCaseMissing(c, args, { tools: 'c' }, true)).toEqual([]);
  });
  it('con caso conocido solo se pregunta lo que pide ese caso', () => {
    expect(discoveryMissing({ kind: 'otro', business: 'Academia' }, false, proyecto.know).map(d => d.key)).toEqual(['need', 'tools']);
  });
  it('sin caso conocido se pregunta solo lo que pide alguno de los casos del negocio', () => {
    expect(knowOfAll([visita])).toEqual(['need', 'urgency']);
    expect(discoveryMissing({}, true, undefined, knowOfAll([visita])).map(d => d.key)).toEqual(['need', 'urgency']);
  });
  it('quien viene de una campaña va al caso que nombra su producto, al de la demostración o al único que hay', () => {
    expect(campaignCase([visita, proyecto], 'Agenda en línea')?.key).toBe(proyecto.key);
    expect(campaignCase([visita, proyecto], 'Otra cosa')?.key).toBe(proyecto.key);
    expect(campaignCase([visita], 'Otra cosa')?.key).toBe(visita.key);
    expect(campaignCase([], 'Otra cosa')).toBeUndefined();
  });
});
