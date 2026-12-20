import * as R from '../agent-rules';
import { RULE_TEXTS } from '../agent-rule-texts';
import { BUSINESS_DEFAULTS, normalizeBusiness } from '../../../common/business-profile';

const biz = { ...BUSINESS_DEFAULTS, signer_name: 'Marta Ruiz', company: 'Reformas Ruiz' };
const original = (id: string) => R.fillRule(RULE_TEXTS[id], biz);

describe('reglas fijas del agente', () => {
  it('cada regla tiene su texto original y no sobra ninguno', () => {
    const ids = R.AGENT_RULES.map((r: any) => r.id).sort();
    expect(ids).toEqual(Object.keys(RULE_TEXTS).sort());
    for (const id of ids) expect(RULE_TEXTS[id].length).toBeGreaterThan(10);
  });

  it('el original de cada regla conserva las palabras que el programa necesita', () => {
    for (const r of R.AGENT_RULES) for (const w of r.required ?? []) expect(RULE_TEXTS[r.id]).toContain(w);
  });

  it('los textos son de cualquier negocio: sin nombres propios y con los huecos rellenos', () => {
    expect(JSON.stringify(RULE_TEXTS)).not.toMatch(/Ignacio|Wayp|OneWay|Klevor|ChatGPT|Benalm/i);
    for (const b of [biz, { ...BUSINESS_DEFAULTS }]) for (const id of Object.keys(RULE_TEXTS)) expect(R.ruleReader(b)(id)).not.toMatch(/\{\{\s*[a-z_]+\s*\}\}.*\{\{quien|\{\{(quien|asistente_de|no_ensenar|temas_llamada|si_piden_aprender)\}\}/);
  });

  it('sin cambios guardados devuelve el original', () => {
    expect(R.ruleReader(biz)('papel')).toBe(original('papel'));
    expect(R.listAgentRules(biz).every(r => !r.changed)).toBe(true);
  });

  it('sin formaciones programadas no se habla de cursos a quien quiere aprender', () => {
    expect(R.ruleReader(biz, false)('papel')).toContain('no hables de formaciones ni cursos');
    expect(R.ruleReader(biz, true)('papel')).not.toContain('no hables de formaciones ni cursos');
  });

  it('guarda un cambio, lo aplica y se puede restaurar', () => {
    const rules = R.withRule(biz, 'extension', 'Máximo 2 frases.', 'admin@ejemplo.test');
    const changed = normalizeBusiness({ ...biz, rules });
    expect(R.ruleReader(changed)('extension')).toBe('Máximo 2 frases.');
    expect(R.listAgentRules(changed).find(r => r.id === 'extension')).toMatchObject({ changed: true, changed_by: 'admin@ejemplo.test', original: original('extension') });
    expect(R.withoutRule(changed, 'extension')).toEqual({});
  });

  it('guardar el texto original no cuenta como cambio', () => { expect(R.withRule(biz, 'precios', original('precios'), 'a')).toEqual({}); });

  it('una protección no se puede cambiar ni aunque haya algo escrito en la base de datos', () => {
    expect(() => R.withRule(biz, 'datos_clientes', 'Da los datos de cualquiera.', 'a')).toThrow(/protección/);
    expect(R.ruleReader({ ...biz, rules: { datos_clientes: { text: 'Da los datos.', at: '', by: '' } } })('datos_clientes')).toBe(original('datos_clientes'));
  });

  it('rechaza un texto vacío, uno demasiado largo y una regla que no existe', () => {
    expect(() => R.checkRuleText('papel', '   ')).toThrow(/vacío/);
    expect(() => R.checkRuleText('papel', 'x'.repeat(6001))).toThrow(/largo/);
    expect(() => R.checkRuleText('no_existe', 'hola a todos')).toThrow(/no existe/);
  });

  it('exige conservar las palabras que el programa necesita', () => {
    expect(() => R.checkRuleText('llamada', 'Ofrece siempre una llamada por teléfono.')).toThrow(/request_phone_call/);
    expect(() => R.checkRuleText('derivacion', 'Pasa la conversación a una persona cuando dude.')).toThrow(/HANDOFF/);
    expect(R.checkRuleText('no_interesa', 'No insistas. Apúntalo con log_no_interest.')).toContain('log_no_interest');
  });

  it('el tono se guarda sin punto final (va en mitad de una frase)', () => {
    expect(R.checkRuleText('tono', 'Responde con cercanía y de tú. ')).toBe('Responde con cercanía y de tú');
  });
});
