// Ensayo de db/factuign-instalacion.sql sobre una base vacía en memoria (pglite), con los esquemas
// auth y storage y los roles de Supabase simulados. Uso, desde una carpeta temporal:
//   npm i @electric-sql/pglite @electric-sql/pglite-pgvector && node <ruta>/db/probar-instalacion.mjs <ruta>/db/factuign-instalacion.sql
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import fs from 'fs';

const sql = fs.readFileSync(process.argv[2], 'utf8');
const db = new PGlite({ extensions: { vector, pg_trgm, 'uuid-ossp': uuid_ossp } });
await db.exec(`
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
  CREATE SCHEMA auth; CREATE SCHEMA storage;
  CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text);
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
  CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'service_role' $$;
  CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text);
  CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array(name, '/') $$;
`);
for (const pass of [1, 2]) {
  try { await db.exec(sql); console.log(`pasada ${pass}: correcta`); }
  catch (e) { console.log(`pasada ${pass}: ERROR → ${e.message}`); if (e.position) console.log(sql.slice(Math.max(0, e.position - 300), +e.position + 120)); process.exit(1); }
}
const q = async (s) => (await db.query(s)).rows;
const tables = await q(`SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname='public' ORDER BY 1`);
console.log(`tablas: ${tables.length} · sin RLS: ${tables.filter(t => !t.rowsecurity).map(t => t.tablename).join(', ') || 'ninguna'}`);
console.log('buckets:', (await q(`SELECT id, public FROM storage.buckets ORDER BY 1`)).map(b => `${b.id}${b.public ? ' (público)' : ''}`).join(', '));
console.log('migraciones registradas:', (await q(`SELECT count(*)::int n FROM schema_migrations`))[0].n);
const leaks = await q(`SELECT grantee, count(*)::int n FROM information_schema.role_table_grants WHERE table_schema='public' AND grantee IN ('anon','authenticated') GROUP BY 1`);
console.log('permisos de tabla para anon/authenticated:', leaks.length ? JSON.stringify(leaks) : 'ninguno');
const fn = await q(`SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE')) AND p.prokind='f' AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid=p.oid AND d.deptype='e')`);
console.log('funciones ejecutables por anon/authenticated:', fn.map(f => f.proname).join(', ') || 'ninguna');
console.log('política users_update_self:', (await q(`SELECT count(*)::int n FROM pg_policies WHERE policyname='users_update_self'`))[0].n ? 'SIGUE' : 'eliminada');
const cols = await q(`SELECT table_name||'.'||column_name c FROM information_schema.columns WHERE table_schema='public' AND column_name IN ('full_analysis','payment_plan','accepted_ip','billing_email','business','start_date','contact_data','kind')`);
console.log('columnas clave:', cols.map(c => c.c).sort().join(', '));
// Estados de factura
await db.exec(`INSERT INTO tenants (id,name) VALUES ('00000000-0000-0000-0000-000000000001','T');
  INSERT INTO clients (id,tenant_id,name,email) VALUES ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','C','c@c.es');`);
const invCols = (await q(`SELECT column_name, is_nullable, column_default FROM information_schema.columns WHERE table_name='invoices' AND is_nullable='NO' AND column_default IS NULL`)).map(c => c.column_name);
console.log('columnas obligatorias de invoices sin valor por defecto:', invCols.join(', '));
