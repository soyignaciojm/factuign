#!/usr/bin/env node
/**
 * Genera db/factuign-instalacion.sql: toda la base de datos de una instalación nueva
 * en un único fichero y una única transacción (o se aplica entera o no se aplica nada).
 *
 *   node db/build-install-sql.js            genera el fichero
 *   node db/build-install-sql.js --check    falla si el fichero guardado no está al día
 *
 * Orden: db/install/00_antes.sql → supabase/migrations/* → db/install/90_despues.sql.
 * Las migraciones posteriores a la instalación (db/migrations/04x_…) las aplica el actualizador.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const migDir = path.join(root, 'supabase', 'migrations');
const out = path.join(__dirname, 'factuign-instalacion.sql');

// Migraciones que no deben entrar en una instalación nueva (ninguna por ahora).
const SKIP = [];

const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n').trim();
/** Las migraciones no pueden abrir ni cerrar la transacción: la lleva el fichero completo. */
const stripTx = (sql) => sql.replace(/^\s*(BEGIN|COMMIT|START TRANSACTION)\s*;\s*$/gim, '');
/**
 * Hace repetibles las sentencias que no lo son por sí mismas, para que el fichero se pueda
 * volver a aplicar sin error: antes de cada CREATE POLICY / CREATE TRIGGER se borra el anterior.
 */
const repeatable = (sql) => sql
  .replace(/\bCREATE (UNIQUE )?INDEX (?!IF NOT EXISTS|CONCURRENTLY)/gi, (_m, u) => `CREATE ${u || ''}INDEX IF NOT EXISTS `)
  .replace(/\bCREATE TABLE (?!IF NOT EXISTS)/gi, 'CREATE TABLE IF NOT EXISTS ')
  .replace(/^([ \t]*)CREATE POLICY\s+("[^"]+"|\w+)\s+ON\s+([\w."]+)/gim,
    (m, ind, name, table) => `${ind}DROP POLICY IF EXISTS ${name} ON ${table};\n${m}`)
  .replace(/^([ \t]*)CREATE TRIGGER\s+(\w+)([\s\S]*?)\sON\s+([\w."]+)/gim,
    (m, ind, name, _mid, table) => `${ind}DROP TRIGGER IF EXISTS ${name} ON ${table};\n${m}`);

const migrations = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()
  .filter((f) => !SKIP.some((re) => re.test(f)));

const parts = [
  '-- factuIGN: instalación completa sobre una base de datos de Supabase vacía.',
  '-- GENERADO por db/build-install-sql.js. No editar a mano: cambia las fuentes y vuelve a generar.',
  'BEGIN;',
  '',
  '-- ===== db/install/00_antes.sql =====',
  read(path.join(__dirname, 'install', '00_antes.sql')),
];
for (const f of migrations) {
  parts.push('', `-- ===== ${f} =====`, repeatable(stripTx(read(path.join(migDir, f)))));
}
parts.push(
  '', '-- ===== db/install/90_despues.sql =====',
  read(path.join(__dirname, 'install', '90_despues.sql')),
  '', '-- Migraciones ya incluidas en esta instalación',
  'INSERT INTO schema_migrations (name) VALUES',
  migrations.map((f) => `  ('${f.replace(/\.sql$/, '')}')`).join(',\n'),
  'ON CONFLICT (name) DO NOTHING;',
  '', 'COMMIT;',
  '', "NOTIFY pgrst, 'reload schema';", '',
);
const sql = parts.join('\n');

if (process.argv.includes('--check')) {
  const current = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (current !== sql) { console.error('db/factuign-instalacion.sql no está al día: ejecuta node db/build-install-sql.js'); process.exit(1); }
  console.log('db/factuign-instalacion.sql está al día');
} else {
  fs.writeFileSync(out, sql);
  console.log(`Generado ${path.relative(root, out)} (${migrations.length} migraciones, ${sql.split('\n').length} líneas)`);
}
