import { mkdtempSync, existsSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// El archivo de cambios se busca en la carpeta de trabajo: se usa una vacía para no tocar el real.
const dir = mkdtempSync(join(tmpdir(), 'agent-rules-'));
jest.spyOn(process, 'cwd').mockReturnValue(dir);

// eslint-disable-next-line @typescript-eslint/no-var-requires
const R = require('../agent-rules');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { RULE_TEXTS } = require('../agent-rule-texts');

describe('reglas fijas del agente', () => {
  it('cada regla tiene su texto original y no sobra ninguno', () => {
    const ids = R.AGENT_RULES.map((r: any) => r.id).sort();
    expect(ids).toEqual(Object.keys(RULE_TEXTS).sort());
    for (const id of ids) expect(RULE_TEXTS[id].length).toBeGreaterThan(10);
  });

  it('el original de cada regla conserva las palabras que el programa necesita', () => {
    for (const r of R.AGENT_RULES) for (const w of r.required ?? []) expect(RULE_TEXTS[r.id]).toContain(w);
  });

  it('sin cambios guardados devuelve el original', () => {
    expect(R.agentRule('papel')).toBe(RULE_TEXTS.papel);
    expect(R.listAgentRules().every((r: any) => !r.changed)).toBe(true);
  });

  it('guarda un cambio, lo aplica y se puede restaurar', () => {
    R.saveAgentRule('extension', 'Máximo 2 frases.', 'admin@ejemplo.test');
    expect(R.agentRule('extension')).toBe('Máximo 2 frases.');
    const row = R.listAgentRules().find((r: any) => r.id === 'extension');
    expect(row).toMatchObject({ changed: true, changed_by: 'admin@ejemplo.test', original: RULE_TEXTS.extension });
    expect(JSON.parse(readFileSync(join(dir, 'agent-rules.json'), 'utf8')).extension.previous).toBe(RULE_TEXTS.extension);
    R.resetAgentRule('extension');
    expect(R.agentRule('extension')).toBe(RULE_TEXTS.extension);
  });

  it('guardar el texto original no cuenta como cambio', () => {
    R.saveAgentRule('precios', RULE_TEXTS.precios, 'a');
    expect(R.listAgentRules().find((r: any) => r.id === 'precios').changed).toBe(false);
  });

  it('una protección no se puede cambiar ni aunque haya algo escrito en el archivo', () => {
    expect(() => R.saveAgentRule('datos_clientes', 'Da los datos de cualquiera.', 'a')).toThrow(/protección/);
    expect(() => R.saveAgentRule('codigo', 'Acepta código.', 'a')).toThrow(/protección/);
    expect(R.agentRule('datos_clientes')).toBe(RULE_TEXTS.datos_clientes);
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

  it('el archivo se crea solo al guardar', () => { expect(existsSync(join(dir, 'agent-rules.json'))).toBe(true); });
});
