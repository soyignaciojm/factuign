import { BUSINESS_DEFAULTS, activeCases, callCaseMissing, callCasesBlock, normalizeBusiness, notesBlock } from '../business-profile';

describe('casos con derecho a cita', () => {
  it('un caso guardado antes de los campos nuevos sigue valiendo', () => {
    const biz = normalizeBusiness({ call_cases: [{ key: 'proyecto', label: 'Proyecto', when: 'una empresa' }] });
    expect(biz.call_cases[0]).toMatchObject({ key: 'proyecto', active: true, know: [], questions: [], tell: '', fallback: '' });
    expect(callCaseMissing(biz.call_cases[0], { need: 'x' })).toBeNull();
  });
  it('limpia lo que no vale y respeta los límites', () => {
    const [c] = normalizeBusiness({ call_cases: [{ label: 'Demo', when: 'x', know: ['business', 'inventado', 'business'], questions: ['a?', '', 'b?', 'c?', 'd?', 'e?', 'f?'], tell: 'Cuesta `100`', active: false }] }).call_cases;
    expect(c.know).toEqual(['business']);
    expect(c.questions).toHaveLength(5);
    expect(c.tell).toBe('Cuesta 100');
    expect(c.active).toBe(false);
    expect(activeCases(normalizeBusiness({ call_cases: [c] }))).toHaveLength(0);
  });
  it('pide lo que falta, cada cosa una sola vez, y después nada', () => {
    const c = normalizeBusiness({ call_cases: [{ label: 'Demo', when: 'x', know: ['business', 'tools', 'budget'], questions: ['¿Qué aplicación te interesa?'] }] }).call_cases[0];
    expect(callCaseMissing(c, {})?.key).toBe('business');
    expect(callCaseMissing(c, { company: 'Acme' })?.key).toBe('tools');
    expect(callCaseMissing(c, { company: 'Acme' }, ['tools'])?.key).toBe('budget');
    expect(callCaseMissing(c, { company: 'Acme', tools: 'Excel' }, [], '¿contáis con presupuesto?')?.key).toBe('q0');
    expect(callCaseMissing(c, { company: 'Acme', tools: 'Excel', budget: 'no lo sé', answers: ['La primera'] })).toBeNull();
    expect(callCaseMissing(c, {}, ['business', 'tools', 'budget', 'q0'])).toBeNull();
  });
  it('el agente recibe cada caso con lo que debe preguntar', () => {
    const block = callCasesBlock(normalizeBusiness({ call_cases: [{ label: 'Demo', when: 'quien quiere verla', know: ['tools'], questions: ['¿Cuál?'], tell: 'Tiene un coste', fallback: 'ofrece algo a medida' }] }).call_cases);
    expect(block).toContain('[demo]');
    expect(block).toContain('Cómo lo hacen hoy');
    expect(block).toContain('¿Cuál?');
    expect(block).not.toContain('Tiene un coste'); // las condiciones las envía el programa
    expect(block).toContain('ofrece algo a medida');
    expect(callCasesBlock([])).toBe('');
  });
  it('los casos por defecto son genéricos', () => {
    expect(JSON.stringify(BUSINESS_DEFAULTS)).not.toMatch(/Ignacio|OneWay|Wayp/i);
  });
});

describe('indicaciones del administrador', () => {
  it('se limpian, se limitan y solo las activas llegan al agente', () => {
    const biz = normalizeBusiness({ agent_notes: [{ text: '  No ofrezcas   descuentos\n' }, { text: 'a' }, { text: 'Norma apagada', active: false }, ...Array.from({ length: 60 }, () => ({ text: 'otra norma más' }))] });
    expect(biz.agent_notes[0].text).toBe('No ofrezcas descuentos');
    expect(biz.agent_notes).toHaveLength(40);
    expect(new Set(biz.agent_notes.map(n => n.id)).size).toBe(40);
    const block = notesBlock(biz.agent_notes);
    expect(block).toContain('- No ofrezcas descuentos');
    expect(block).not.toContain('Norma apagada');
    expect(block).toContain('reglas de protección');
    expect(notesBlock([])).toBe('');
  });
});
