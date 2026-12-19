import { callCaseMissing, callCasesBlock, checkCallCases, DEFAULT_CASES } from '../agent-call-cases';
import { discoveryMissing } from '../whatsapp-guard.util';

// El caso de demo ya no trae pregunta propia (qué aplicación encaja lo decide el agente): aquí se le pone una para probar el mecanismo.
const demo = { ...DEFAULT_CASES.find(c => c.id === 'demo_aplicaciones')!, questions: ['¿Usáis ya alguna herramienta parecida?'] };
const formacion = DEFAULT_CASES.find(c => c.id === 'formacion_empresa')!;

describe('casos de videollamada', () => {
  it('los casos de fábrica pasan la validación y conservan su identificador', () => {
    const out = checkCallCases(DEFAULT_CASES);
    expect(out.map(c => c.id)).toEqual(['formacion_empresa', 'consultoria_ia', 'centro_formacion', 'demo_aplicaciones']);
  });

  it('un caso nuevo recibe identificador y se limpian sus textos', () => {
    const [c] = checkCallCases([{ name: '  Auditoría de procesos ', who: 'Empresas que quieren revisar sus procesos.', know: ['business', 'inventado'], questions: ['¿Cuántas sedes tenéis?', '  '], tell: 'x\u0000y' }], () => 'caso_abc123');
    expect(c).toMatchObject({ id: 'caso_abc123', name: 'Auditoría de procesos', active: true, know: ['business'], questions: ['¿Cuántas sedes tenéis?'], tell: 'xy' });
  });

  it('rechaza listas vacías, sin nombre, sin destinatario, con demasiadas preguntas o sin ninguno activo', () => {
    expect(() => checkCallCases([])).toThrow();
    expect(() => checkCallCases('x')).toThrow();
    expect(() => checkCallCases([{ name: 'a', who: 'Empresas que quieren algo.' }])).toThrow();
    expect(() => checkCallCases([{ name: 'Caso', who: 'corto' }])).toThrow();
    expect(() => checkCallCases([{ ...demo, questions: ['1?', '2?', '3?', '4?', '5?', '6?'] }])).toThrow();
    expect(() => checkCallCases([{ ...demo, active: false }])).toThrow();
    expect(() => checkCallCases(Array.from({ length: 9 }, () => ({ ...demo, id: '' })))).toThrow();
  });

  it('dos casos con el mismo identificador no chocan', () => {
    let n = 0;
    const out = checkCallCases([demo, demo], () => `caso_${++n}xx`);
    expect(new Set(out.map(c => c.id)).size).toBe(2);
  });

  it('dice lo que falta por saber en la demo: empresa, necesidad, herramientas, tamaño y la pregunta propia', () => {
    expect(callCaseMissing(demo, {}, {}, false)).toHaveLength(5);
    const rest = callCaseMissing(demo, { company: 'Academia Ruiz', need: 'Llevar presupuestos y facturas', people: '3' }, { tools: 'Excel' }, false);
    expect(rest).toEqual(['Usáis ya alguna herramienta parecida']);
    expect(callCaseMissing(demo, { company: 'Academia Ruiz', need: 'Facturas', people: '3', answers: ['No'] }, { tools: 'Excel' }, false)).toEqual([]);
  });

  it('una respuesta vacía o «no lo ha dicho» no cuenta', () => {
    expect(callCaseMissing(demo, { company: 'No especificado', need: 'x', people: '3', answers: ['?'] }, { tools: 'Excel' }, false)).toHaveLength(2);
  });

  it('el presupuesto se da por visto si ya se preguntó', () => {
    const args = { company: 'a', need: 'b', people: '10', deadline: 'enero' };
    expect(callCaseMissing(formacion, args, { tools: 'c' }, false)).toEqual(['qué presupuesto aproximado maneja (pregúntalo una sola vez)']);
    expect(callCaseMissing(formacion, args, { tools: 'c' }, true)).toEqual([]);
  });

  it('el bloque para el agente nombra cada caso y no adelanta el texto de condiciones', () => {
    const block = callCasesBlock(DEFAULT_CASES.map(c => (c.id === demo.id ? demo : c)));
    expect(block).toContain('reason_type «demo_aplicaciones»');
    expect(block).toContain('¿Usáis ya alguna herramienta parecida?');
    expect(callCasesBlock(DEFAULT_CASES)).not.toContain('Qué aplicación te interesa');
    expect(block).not.toContain('coste inicial de integración');
  });

  it('con caso conocido solo se pregunta lo que pide ese caso', () => {
    const data = { kind: 'otro', business: 'Academia' };
    expect(discoveryMissing(data, false, demo.know).map(d => d.key)).toEqual(['need', 'tools', 'volume']);
    expect(discoveryMissing(data, true).map(d => d.key)).toEqual(['need', 'tools', 'volume', 'urgency', 'budget']);
  });
});
