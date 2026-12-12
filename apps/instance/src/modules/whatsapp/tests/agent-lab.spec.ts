import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const back = process.cwd();
process.chdir(mkdtempSync(join(tmpdir(), 'agent-lab-')));
/* eslint-disable @typescript-eslint/no-var-requires */
const { AgentLabService, describeCase } = require('../agent-lab.service');
const { clearBusinessCache, normalizeBusiness } = require('../../../common/business-profile');
afterAll(() => process.chdir(back));

/** Base de datos de mentira: una sola empresa con su perfil. */
function fakeDb(business: any = {}) {
  const row: any = { id: 't', name: 'Empresa', business };
  const q: any = { select: () => q, eq: () => q, limit: () => q, maybeSingle: async () => ({ data: row, error: null }), update: (v: any) => { Object.assign(row, v); return { eq: async () => ({ error: null }) }; } };
  return { row, sb: { from: () => q } };
}
const lab = (db: any) => { clearBusinessCache(); return new AgentLabService(db.sb, {} as any, {} as any) as any; };

describe('probar al agente: propuestas', () => {
  it('describe un caso', () => {
    const c = normalizeBusiness({}).call_cases[0];
    expect(describeCase(c)).toContain('A quién');
    expect(describeCase(undefined)).toMatch(/no exist/i);
  });
  it('una función desconocida no produce ningún cambio', () => {
    expect(() => lab(fakeDb()).buildProposal('cambiar_proteccion', { texto: 'x' }, [], [], null)).toThrow();
  });
  it('proponer no guarda; guardar y deshacer una indicación deja el perfil como estaba', async () => {
    const db = fakeDb({});
    const s = lab(db);
    const p = s.buildProposal('guardar_indicacion', { texto: 'No ofrezcas descuentos en ningún caso', resumen: 'Sin descuentos' }, normalizeBusiness({}).call_cases, [], null);
    expect(p.kind).toBe('note');
    expect(db.row.business.agent_notes).toBeUndefined();
    s.proposals.set(p.id, p);
    const done = await s.apply('t', p.id, 'prueba');
    expect(db.row.business.agent_notes.map((n: any) => n.text)).toEqual(['No ofrezcas descuentos en ningún caso']);
    await expect(s.apply('t', p.id, 'prueba')).rejects.toThrow();
    await s.undo('t', done.change_id);
    expect(db.row.business.agent_notes).toEqual([]);
    await expect(s.undo('t', done.change_id)).rejects.toThrow();
  });
  it('cambiar un caso conserva el resto del perfil y se puede deshacer', async () => {
    const db = fakeDb({ signer_name: 'Marta Ruiz' });
    const s = lab(db);
    const cases = normalizeBusiness({}).call_cases;
    const first = cases[0];
    const p = s.buildProposal('cambiar_caso', { id: first.key, name: first.label, who: first.when, know: ['business', 'need', 'volume'], questions: ['¿Cuántos empleados sois?'], tell: '', fallback: '', active: true, resumen: 'Pregunta el tamaño' }, cases, [], null);
    expect(p.after).toContain('¿Cuántos empleados sois?');
    s.proposals.set(p.id, p);
    const done = await s.apply('t', p.id, 'prueba');
    expect(db.row.business.call_cases[0].know).toContain('volume');
    expect(db.row.business.signer_name).toBe('Marta Ruiz');
    await s.undo('t', done.change_id);
    expect(db.row.business.call_cases[0].questions).toEqual([]);
  });
  it('no deja la lista sin ningún caso activo ni un caso sin nombre', () => {
    const one = normalizeBusiness({ call_cases: [{ key: 'a', label: 'A', when: 'x' }] }).call_cases;
    const s = lab(fakeDb());
    expect(() => s.buildProposal('cambiar_caso', { id: 'a', name: 'A', who: 'x', active: false }, one, [], null)).toThrow();
    expect(() => s.buildProposal('cambiar_caso', { id: '', name: '', who: 'x' }, one, [], null)).toThrow();
  });
});
