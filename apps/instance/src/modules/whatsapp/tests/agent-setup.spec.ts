import { normalizeBusiness } from '../../../common/business-profile';
import { aiProblem, checkProposal, cleanFacts, inventedData, missingTopics, pageText, profilePatch, SETUP_TOPICS } from '../agent-setup.util';

const facts = Object.fromEntries(SETUP_TOPICS.map(t => [t.key, 'algo']));
const good = () => ({
  signer_name: 'Marta Ruiz', signer_role: 'reformas', business_type: 'Reformas', objectives: ['qualify', 'book'], no_teach: 'no expliques cómo se hace una reforma',
  products: [{ id: '', name: 'Cambio de bañera', kind: 'servicio', what: 'Cambiamos la bañera por un plato de ducha en un día', who: 'Particulares con baño antiguo', signals: 'mi madre no puede entrar en la bañera', next: 'visita' }],
  call_cases: [{ label: 'Visita para medir', when: 'un particular que quiere cambiar su baño', know: ['need', 'urgency'], questions: ['¿En qué zona está la casa?'] }],
  phone_call: { enabled: true, topics: 'el precio' },
  business_text: 'Atiendes a particulares de Valencia que quieren reformar su baño. El cambio de bañera por plato de ducha cuesta desde 1.290 € con la obra incluida. La visita para medir es gratuita.',
  faqs: [{ q: '¿Cuánto tarda?', a: 'Un día.' }], notes: ['No ofrezcas descuentos'],
});
const told = 'Soy Marta Ruiz. Cambiar la bañera sale desde 1290 euros. La web es www.reformas-ruiz.es y el teléfono 612 34 56 78';

describe('agente de puesta en marcha', () => {
  it('sabe qué falta por preguntar y no pierde lo ya contado', () => {
    expect(missingTopics({}).length).toBe(SETUP_TOPICS.filter(t => t.required).length);
    expect(missingTopics(facts)).toEqual([]);
    const f = cleanFacts({ actividad: 'Reformas' }, { oferta: 'Baños', actividad: '', inventado: 'x' });
    expect(f).toEqual({ actividad: 'Reformas', oferta: 'Baños' });
  });
  it('una propuesta completa pasa y se puede volver a comprobar sin que cambie', () => {
    const r = checkProposal(good(), told) as any;
    expect(r.error).toBeUndefined();
    expect(r.proposal.call_cases[0]).toMatchObject({ key: 'visita_para_medir', active: true, know: ['need', 'urgency'] });
    expect((checkProposal(r.proposal, told) as any).proposal).toEqual(r.proposal);
  });
  it('rechaza lo que nadie ha dicho: importes, webs, correos y teléfonos', () => {
    expect((checkProposal({ ...good(), business_text: good().business_text + ' El alicatado cuesta 45 €/m².' }, told) as any).error).toContain('45 €');
    expect(inventedData('Escríbenos a hola@otra.es o en https://otra.es/pedir o al 699 11 22 33', told)).toHaveLength(3);
    expect(inventedData('Desde 1.290,00 €, en www.reformas-ruiz.es o en el +34 612345678', told)).toEqual([]);
    expect(inventedData('Cuesta 129 €', told)).toEqual(['129 €']);
  });
  it('rechaza huecos, textos cortos, sin productos y citas sin ningún caso', () => {
    expect(checkProposal({ ...good(), business_text: good().business_text + ' Horario: [poner horario]' }, told)).toHaveProperty('error');
    expect(checkProposal({ ...good(), business_text: 'Reformas.' }, told)).toHaveProperty('error');
    expect(checkProposal({ ...good(), products: [] }, told)).toHaveProperty('error');
    expect(checkProposal({ ...good(), call_cases: [] }, told)).toHaveProperty('error');
    expect(checkProposal({ ...good(), objectives: ['qualify'], call_cases: [] }, told)).toHaveProperty('proposal');
    expect(checkProposal(null, told)).toHaveProperty('error');
  });
  it('un negocio que no da citas se queda sin casos (no vuelven los de fábrica)', () => {
    const p = (checkProposal({ ...good(), objectives: ['qualify'], call_cases: [] }, told) as any).proposal;
    expect(normalizeBusiness(profilePatch(p, { agent_notes: [] })).call_cases).toEqual([]);
  });
  it('las indicaciones nuevas se suman a las que había, sin repetirse', () => {
    const p = (checkProposal(good(), told) as any).proposal;
    const cur = normalizeBusiness({ agent_notes: [{ text: 'no ofrezcas descuentos' }, { text: 'Trata de usted' }] });
    expect(normalizeBusiness(profilePatch(p, cur)).agent_notes).toHaveLength(2);
  });
  it('de una página web se queda solo con el texto', () => {
    const t = pageText('<html><head><title>Reformas Ruiz</title><style>x{}</style></head><body><script>alert(1)</script><h1>Ba&ntilde;os</h1><p>Desde 1290&euro;</p></body></html>');
    expect(t).toBe('Reformas Ruiz\nBaños\nDesde 1290€');
  });
  it('si la IA no contesta, lo dice en llano', () => {
    expect(aiProblem('You have no credits remaining. Add credits…')).toContain('no tiene crédito');
    expect(aiProblem('Incorrect API key provided')).toContain('clave');
    expect(aiProblem(undefined)).toContain('un minuto');
  });
});
