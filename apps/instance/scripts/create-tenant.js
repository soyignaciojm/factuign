#!/usr/bin/env node
/**
 * Crea el negocio y su usuario administrador en una instalación recién montada.
 * Sin preguntas: lo usa el alta automática.
 *
 *   SUPABASE_URL=… SUPABASE_SERVICE_KEY=… node create-tenant.js --email a@b.es --name "Ana" --company "Ana SL"
 *
 * Se puede repetir sin duplicar nada. La contraseña inicial es aleatoria y no se muestra:
 * el cliente fija la suya con el enlace de acceso que recibe por correo.
 * Devuelve por la salida una línea JSON: {"tenant_id":"…","user_id":"…","created":true}
 */
const { createClient } = require('@supabase/supabase-js');
const { randomBytes } = require('crypto');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? String(process.argv[i + 1] ?? '').trim() : '';
}

async function findUserByEmail(admin, email) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`Auth: ${error.message}`);
    const hit = data.users.find((u) => (u.email || '').toLowerCase() === email);
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
  return null;
}

(async () => {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  const email = arg('email').toLowerCase();
  const name = arg('name');
  const company = arg('company') || name;
  if (!url || !key) throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_KEY');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Correo no válido');
  if (!company) throw new Error('Falta --company o --name');

  const admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  // 1. Usuario de acceso (si ya existe de un intento anterior, se reutiliza)
  let user = await findUserByEmail(admin, email);
  let created = false;
  if (!user) {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: randomBytes(24).toString('base64url'),
      email_confirm: true,
      user_metadata: { full_name: name },
    });
    if (error) throw new Error(`Auth: ${error.message}`);
    user = data.user;
    created = true;
  }

  // 2. Negocio: una instalación tiene uno solo
  const { data: row, error: rowErr } = await admin.from('users').select('tenant_id').eq('id', user.id).maybeSingle();
  if (rowErr) throw new Error(`Users: ${rowErr.message}`);
  let tenantId = row?.tenant_id ?? null;

  if (!tenantId) {
    const { data: existing, error: exErr } = await admin.from('tenants').select('id').order('created_at').limit(1);
    if (exErr) throw new Error(`Tenant: ${exErr.message}`);
    tenantId = existing?.[0]?.id ?? null;
  }
  if (!tenantId) {
    const { data: tenant, error } = await admin.from('tenants')
      .insert({ name: company, email, currency: 'EUR', primary_color: '#0ea5e9', secondary_color: '#0f172a' })
      .select('id').single();
    if (error) throw new Error(`Tenant: ${error.message}`);
    tenantId = tenant.id;
    created = true;
  }

  // 3. Ficha del usuario: de aquí salen su rol y su negocio (no de los datos del token)
  const { error: upErr } = await admin.from('users').upsert(
    { id: user.id, tenant_id: tenantId, email, full_name: name || null, role: 'admin', is_active: true },
    { onConflict: 'id' },
  );
  if (upErr) throw new Error(`Users: ${upErr.message}`);

  process.stdout.write(JSON.stringify({ tenant_id: tenantId, user_id: user.id, created }) + '\n');
})().catch((e) => { process.stderr.write(`ERROR: ${e.message}\n`); process.exit(1); });
