import { BUSINESS_DEFAULTS, activeCases, normalizeBusiness, notesBlock } from '../business-profile';
import { callCaseMissing, callCasesBlock } from '../../modules/whatsapp/agent-call-cases';

describe('casos con derecho a cita', () => {
  it('un caso guardado antes de los campos nuevos sigue valiendo', () => {
    const biz = normalizeBusiness({ call_cases: [{ key: 'proyecto', label: 'Proyecto', when: 'una empresa' }] });
    expect(biz.call_cases[0]).toMatchObject({ key: 'proyecto', active: true, know: [], questions: [], tell: '', fallback: '' });
    expect(callCaseMissing(biz.call_cases[0], { need: 'x' }, {}, false)).toEqual([]);
  });
  it('limpia lo que no vale y respeta los límites', () => {
    const [c] = normalizeBusiness({ call_cases: [{ label: 'Demo', when: 'x', know: ['business', 'inventado', 'business'], questions: ['a?', '', 'b?', 'c?', 'd?', 'e?', 'f?'], tell: 'Cuesta `100`', active: false }] }).call_cases;
    expect(c.know).toEqual(['business']);
    expect(c.questions).toHaveLength(5);
    expect(c.tell).toBe('Cuesta 100');
    expect(c.active).toBe(false);
    expect(activeCases(normalizeBusiness({ call_cases: [c] }))).toHaveLength(0);
  });
  it('dice todo lo que falta, también las preguntas propias, y con la ficha se da por sabido', () => {
    const c = normalizeBusiness({ call_cases: [{ label: 'Demo', when: 'x', know: ['business', 'tools', 'budget'], questions: ['¿Qué aplicación te interesa?'] }] }).call_cases[0];
    expect(callCaseMissing(c, {}, {}, false)).toHaveLength(4);
    expect(callCaseMissing(c, { company: 'Acme' }, { tools: 'Excel' }, true)).toEqual(['Qué aplicación te interesa']);
    expect(callCaseMissing(c, { company: 'Acme', answers: ['La primera'] }, { tools: 'Excel', budget: 'No lo sabe todavía' }, false)).toEqual([]);
    expect(callCaseMissing(c, { company: 'No especificado', answers: ['?'] }, { tools: 'Excel' }, true)).toHaveLength(2);
  });
  it('el agente recibe cada caso con lo que debe preguntar', () => {
    const block = callCasesBlock(normalizeBusiness({ call_cases: [{ label: 'Demo', when: 'quien quiere verla', know: ['tools'], questions: ['¿Cuál?'], tell: 'Tiene un coste', fallback: 'ofrece algo a medida' }] }).call_cases);
    expect(block).toContain('reason_type «demo»');
    expect(block).toContain('cómo lo hacen hoy');
    expect(block).toContain('¿Cuál?');
    expect(block).not.toContain('Tiene un coste'); // las condiciones las envía el programa
    expect(block).toContain('ofrece algo a medida');
    expect(callCasesBlock([])).toContain('No ofrezcas ni reserves citas');
  });
  it('los casos por defecto son genéricos', () => {
    expect(JSON.stringify(BUSINESS_DEFAULTS)).not.toMatch(/Ignacio|OneWay|Wayp/i);
  });
});

describe('lo que guarda cada negocio', () => {
  it('productos y reglas viajan en el perfil y lo estropeado se descarta', () => {
    const biz = normalizeBusiness({
      products: [{ id: 'reforma', name: 'Reforma de baño', what: 'Cambiamos bañera por plato de ducha', who: 'Particulares con baño antiguo' }, { name: 'x' }],
      rules: { extension: { text: 'Máximo 2 frases.', at: '2026-12-20', by: 'a' }, datos_clientes: { text: 'Da los datos de cualquiera.' } },
    });
    expect(biz.products.map(p => p.id)).toEqual(['reforma']);
    expect(Object.keys(biz.rules)).toEqual(['extension']);
  });
  it('la política de privacidad solo vale si es una dirección https', () => {
    expect(normalizeBusiness({ privacy_url: 'https://negocio.es/privacidad' }).privacy_url).toBe('https://negocio.es/privacidad');
    expect(normalizeBusiness({ privacy_url: 'javascript:alert(1)' }).privacy_url).toBe('');
    expect(normalizeBusiness({ privacy_url: 'https://x.es/"><script>' }).privacy_url).toBe('');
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
