import { BadRequestException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'fs';
import { join } from 'path';

/**
 * Indicaciones del administrador: normas cortas que el administrador le da al agente desde «Probar al agente»
 * («no ofrezcas descuentos», «si preguntan por X, di Y»). Se guardan en agent-notes.json (fuera de git) y
 * aiReply las añade al texto fijo, por debajo de las protecciones: nunca mandan sobre ellas.
 */
export interface AgentNote { id: string; text: string; active: boolean; at: string }

const FILE = join(process.cwd(), 'agent-notes.json');
export const MAX_NOTES = 40;
export const MAX_NOTE_LENGTH = 400;

let cache: { mtime: number; data: AgentNote[] } | null = null;

// eslint-disable-next-line no-control-regex
const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').replace(/[\u0000-\u001f\u007f`]/g, '').trim().slice(0, MAX_NOTE_LENGTH);

/** Comprueba la lista y la devuelve limpia. Función pura (probada). */
export function checkNotes(value: unknown, now: () => string = () => new Date().toISOString()): AgentNote[] {
  if (!Array.isArray(value)) throw new BadRequestException('La lista de indicaciones no es válida.');
  if (value.length > MAX_NOTES) throw new BadRequestException(`Como mucho ${MAX_NOTES} indicaciones. Borra alguna que ya no haga falta.`);
  const seen = new Set<string>();
  return value.map((raw: any) => {
    const text = clean(raw?.text);
    if (text.length < 5) throw new BadRequestException('Hay una indicación vacía.');
    let id = /^[a-z0-9]{6,20}$/.test(String(raw?.id ?? '')) ? String(raw.id) : randomBytes(5).toString('hex');
    while (seen.has(id)) id = randomBytes(5).toString('hex');
    seen.add(id);
    return { id, text, active: raw?.active !== false, at: /^\d{4}-\d{2}-\d{2}T/.test(String(raw?.at ?? '')) ? String(raw.at) : now() };
  });
}

export function listNotes(): AgentNote[] {
  try {
    if (!existsSync(FILE)) return [];
    const mtime = statSync(FILE).mtimeMs;
    if (cache && cache.mtime === mtime) return cache.data;
    const data = checkNotes(JSON.parse(readFileSync(FILE, 'utf8')));
    cache = { mtime, data };
    return data;
  } catch {
    return [];
  }
}

export function saveNotes(value: unknown): AgentNote[] {
  const data = checkNotes(value);
  const tmp = `${FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  renameSync(tmp, FILE);
  cache = null;
  return data;
}

/** Bloque para el agente con las indicaciones activas. Pura (probada). */
export function notesBlock(notes: AgentNote[]): string {
  const on = notes.filter(n => n.active);
  if (!on.length) return '';
  return `\nINDICACIONES DEL ADMINISTRADOR (normas propias de este negocio; cúmplelas siempre que no choquen con las reglas de protección que vienen después ni con las comprobaciones del programa, que mandan sobre ellas):\n${on.map(n => `- ${n.text}`).join('\n')}`;
}
