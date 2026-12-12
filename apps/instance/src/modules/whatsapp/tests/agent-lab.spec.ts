import { mkdtempSync, existsSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// Los archivos de configuración se resuelven con process.cwd() al cargar: se trabaja en una carpeta vacía.
const dir = mkdtempSync(join(tmpdir(), 'agent-lab-'));
const back = process.cwd();
process.chdir(dir);
/* eslint-disable @typescript-eslint/no-var-requires */
const { checkNotes, notesBlock, listNotes, MAX_NOTES } = require('../agent-notes');
const { listCallCases } = require('../agent-call-cases');
const { AgentLabService, describeCase } = require('../agent-lab.service');
afterAll(() => process.chdir(back));

const lab = () => new AgentLabService({} as any, {} as any, {} as any);

describe('indicaciones del administrador', () => {
  it('limpia el texto y rechaza las vacías y el exceso', () => {
    const [n] = checkNotes([{ text: '  No ofrezcas   descuentos `nunca`\n' }]);
    expect(n.text).toBe('No ofrezcas descuentos nunca');
    expect(n.active).toBe(true);
    expect(() => checkNotes([{ text: 'a' }])).toThrow();
    expect(() => checkNotes(Array.from({ length: MAX_NOTES + 1 }, () => ({ text: 'una norma cualquiera' })))).toThrow();
    expect(() => checkNotes('x')).toThrow();
  });
  it('solo las activas llegan al agente, y por debajo de las protecciones', () => {
    const block = notesBlock(checkNotes([{ text: 'No ofrezcas descuentos' }, { text: 'Norma apagada', active: false }]));
    expect(block).toContain('- No ofrezcas descuentos');
    expect(block).not.toContain('Norma apagada');
    expect(block).toContain('reglas de protección');
    expect(notesBlock([])).toBe('');
  });
});

describe('propuestas de cambio', () => {
  it('describe un caso con sus campos', () => {
    const d = describeCase(listCallCases()[0]);
    expect(d).toContain('A quién');
    expect(describeCase(undefined)).toMatch(/no exist/i);
  });
  it('una función desconocida no produce ningún cambio', () => {
    expect(() => (lab() as any).buildProposal('cambiar_regla_protegida', { id: 'codigo', text: 'x' }, listCallCases(), [], null)).toThrow();
  });
  it('guardar y deshacer una indicación deja los archivos como estaban', async () => {
    const s = lab() as any;
    const p = s.buildProposal('guardar_indicacion', { texto: 'No ofrezcas descuentos en ningún caso', resumen: 'Sin descuentos' }, listCallCases(), [], null);
    expect(p.kind).toBe('note');
    expect(existsSync(join(dir, 'agent-notes.json'))).toBe(false); // proponer no guarda
    s.proposals.set(p.id, p);
    const done = await s.apply('t', p.id, 'prueba');
    expect(listNotes().map((n: any) => n.text)).toEqual(['No ofrezcas descuentos en ningún caso']);
    await expect(s.apply('t', p.id, 'prueba')).rejects.toThrow(); // no se aplica dos veces
    await s.undo('t', done.change_id);
    expect(listNotes()).toEqual([]);
    await expect(s.undo('t', done.change_id)).rejects.toThrow();
    expect(JSON.parse(readFileSync(join(dir, 'agent-changes.json'), 'utf8'))[0].undone_at).toBeTruthy();
  });
  it('guardar y deshacer un cambio de caso restaura la lista', async () => {
    const s = lab() as any;
    const before = JSON.stringify(listCallCases());
    const first = listCallCases()[0];
    const p = s.buildProposal('cambiar_caso', { ...first, resumen: 'Otra pregunta', questions: ['¿Cuántos empleados sois?'] }, listCallCases(), [], null);
    expect(p.kind).toBe('case');
    s.proposals.set(p.id, p);
    const done = await s.apply('t', p.id, 'prueba');
    expect(listCallCases()[0].questions).toContain('¿Cuántos empleados sois?');
    await s.undo('t', done.change_id);
    expect(JSON.stringify(listCallCases())).toBe(before);
  });
});
