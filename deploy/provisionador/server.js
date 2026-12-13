#!/usr/bin/env node
/**
 * Provisionador: recibe las órdenes de factuIGN (alta, estado, licencia, acceso, copia,
 * borrado de instalaciones de clientes) y las ejecuta con el guion `instancia`.
 *
 * - Escucha solo en 127.0.0.1; a internet sale a través de nginx, que además limita por IP.
 * - Cada petición va firmada (HMAC-SHA256) con el secreto compartido con factuIGN.
 * - No tiene permisos propios sobre Docker: llama por sudo a un único guion de root,
 *   que valida todos sus argumentos. Los datos libres viajan en ficheros, nunca en la orden.
 * - Sin dependencias: solo Node.
 */
'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');

const PORT = Number(process.env.PROV_PORT || 4900);
// Por defecto solo este servidor. Con Traefik delante se escucha en la puerta de la red de las instalaciones.
const HOST = process.env.PROV_HOST || '127.0.0.1';
const SECRET = process.env.PROV_SECRET || '';
const BIN = process.env.PROV_BIN || '/opt/factuign/bin/instancia';
const SOLIC = process.env.PROV_SOLIC || '/var/lib/factuprov/solicitudes';
const SUDO = process.env.PROV_SUDO === 'no' ? null : 'sudo';
const WINDOW_S = 300;
const MAX_BODY = 64 * 1024;

if (SECRET.length < 32) {
  console.error('PROV_SECRET no está definido o es demasiado corto (mínimo 32 caracteres)');
  process.exit(1);
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,30}$/;
const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
const LICENSE_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const validSlug = (s) => typeof s === 'string' && SLUG_RE.test(s) && !s.endsWith('-') && !s.includes('--');

// ── Firma ───────────────────────────────────────────────────────────
const seenNonces = new Map(); // nonce → caducidad (ms)

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

/** Cadena que se firma: instante, número de un solo uso, método, ruta y huella del cuerpo. */
function signingString(ts, nonce, method, url, body) {
  return `${ts}.${nonce}.${method.toUpperCase()}.${url}.${sha256(body)}`;
}

function verify(req, body, now = Date.now()) {
  const ts = String(req.headers['x-prov-timestamp'] || '');
  const nonce = String(req.headers['x-prov-nonce'] || '');
  const sig = String(req.headers['x-prov-signature'] || '');
  if (!/^\d{10}$/.test(ts) || !/^[A-Za-z0-9_-]{16,64}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(sig)) return 'firma ausente o mal formada';
  if (Math.abs(now / 1000 - Number(ts)) > WINDOW_S) return 'petición caducada';
  const good = crypto.createHmac('sha256', SECRET).update(signingString(ts, nonce, req.method, req.url, body)).digest();
  if (!crypto.timingSafeEqual(good, Buffer.from(sig, 'hex'))) return 'firma incorrecta';
  for (const [n, exp] of seenNonces) if (exp < now) seenNonces.delete(n);
  if (seenNonces.has(nonce)) return 'petición repetida';
  seenNonces.set(nonce, now + WINDOW_S * 2000);
  return null;
}

// ── Ejecución del guion ─────────────────────────────────────────────
function command(args) {
  return SUDO ? [SUDO, ['-n', BIN, ...args]] : [BIN, args];
}

/** Ejecuta una orden corta y devuelve su salida JSON. */
function run(args, timeoutMs = 120_000) {
  return new Promise((resolve) => {
    const [cmd, argv] = command(args);
    execFile(cmd, argv, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      const text = String(stdout || '').trim();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { /* salida no JSON */ }
      const message = String(stderr || '').trim().split('\n').pop() || (err ? err.message : '');
      resolve({ ok: !err, json, message: message.replace(/^ERROR:\s*/, '') });
    });
  });
}

// Altas en marcha: slug → { running, exitCode, error, startedAt }
const jobs = new Map();

function startCreate(slug) {
  const [cmd, argv] = command(['crear', slug]);
  const child = spawn(cmd, argv, { stdio: ['ignore', 'ignore', 'pipe'], detached: false });
  const job = { running: true, exitCode: null, error: null, startedAt: new Date().toISOString() };
  let tail = '';
  child.stderr.on('data', (d) => { tail = (tail + d).slice(-2000); });
  child.on('error', (e) => { job.running = false; job.exitCode = -1; job.error = e.message; });
  child.on('close', (code) => {
    job.running = false; job.exitCode = code;
    if (code !== 0) job.error = (tail.trim().split('\n').pop() || `código ${code}`).replace(/^ERROR:\s*/, '');
  });
  jobs.set(slug, job);
}

async function status(slug) {
  const r = await run(['estado', slug], 30_000);
  const st = r.json || { slug, status: 'missing' };
  const job = jobs.get(slug);
  if (job) {
    if (job.running && (st.status === 'missing' || st.status === 'failed')) { st.status = st.status === 'missing' ? 'queued' : 'provisioning'; }
    if (!job.running && job.exitCode !== 0 && st.status !== 'ready') { st.status = 'failed'; st.error = st.error || job.error; }
    st.job = { running: job.running, started_at: job.startedAt };
  }
  return st;
}

function writeRequestFile(name, content) {
  fs.mkdirSync(SOLIC, { recursive: true, mode: 0o700 });
  const file = path.join(SOLIC, name);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// ── Rutas ───────────────────────────────────────────────────────────
function send(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
  res.end(body);
}
const fail = (res, code, message) => send(res, code, { error: message });

async function route(req, res, body) {
  const url = new URL(req.url, 'http://x');
  const parts = url.pathname.split('/').filter(Boolean);
  let data = {};
  if (body.length) {
    try { data = JSON.parse(body.toString('utf8')); } catch { return fail(res, 400, 'cuerpo no válido'); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return fail(res, 400, 'cuerpo no válido');
  }

  if (req.method === 'GET' && url.pathname === '/capacity') {
    const r = await run(['capacidad'], 30_000);
    return r.json ? send(res, 200, r.json) : fail(res, 500, r.message);
  }

  if (parts[0] !== 'instances') return fail(res, 404, 'no existe');

  if (parts.length === 1) {
    if (req.method === 'GET') {
      const r = await run(['listar'], 60_000);
      return r.json ? send(res, 200, r.json) : fail(res, 500, r.message);
    }
    if (req.method === 'POST') {
      const slug = data.slug;
      const email = String(data.email || '').trim().toLowerCase();
      const lic = String(data.license_key || '').trim();
      if (!validSlug(slug)) return fail(res, 400, 'nombre de instalación no válido');
      if (!EMAIL_RE.test(email)) return fail(res, 400, 'correo no válido');
      if (lic && !LICENSE_RE.test(lic)) return fail(res, 400, 'licencia con formato no válido');
      if (jobs.get(slug)?.running) return send(res, 202, await status(slug));
      const current = await status(slug);
      if (current.status === 'ready' || current.status === 'stopped') return fail(res, 409, 'esa instalación ya existe');
      if (current.status === 'missing') {
        const cap = await run(['capacidad'], 30_000);
        if (!cap.json?.can_create) return fail(res, 507, 'sin capacidad: el servidor está lleno');
      }
      writeRequestFile(`${slug}.json`, JSON.stringify({
        email,
        name: String(data.name || '').slice(0, 120),
        company: String(data.company || '').slice(0, 160),
        license_key: lic,
      }));
      startCreate(slug);
      return send(res, 202, await status(slug));
    }
    return fail(res, 405, 'método no admitido');
  }

  const slug = parts[1];
  if (!validSlug(slug)) return fail(res, 400, 'nombre de instalación no válido');
  const action = parts[2];

  if (parts.length === 2 && req.method === 'GET') return send(res, 200, await status(slug));

  if (parts.length === 2 && req.method === 'DELETE') {
    if (data.confirm !== slug) return fail(res, 400, 'falta confirmar el nombre de la instalación');
    if (jobs.get(slug)?.running) return fail(res, 409, 'la instalación se está creando; espera a que termine');
    const r = await run(['borrar', slug, slug], 300_000);
    jobs.delete(slug);
    return r.json ? send(res, r.ok ? 200 : 500, r.json) : fail(res, r.message.includes('no existe') ? 404 : 500, r.message);
  }

  if (parts.length === 3 && req.method === 'POST') {
    if (action === 'retry') {
      if (jobs.get(slug)?.running) return send(res, 202, await status(slug));
      if (!fs.existsSync(path.join(SOLIC, `${slug}.json`))) return fail(res, 409, 'no hay un alta pendiente que reintentar');
      startCreate(slug);
      return send(res, 202, await status(slug));
    }
    const simple = { restart: 'reiniciar', stop: 'parar', start: 'arrancar', backup: 'copia' };
    if (simple[action]) {
      const r = await run([simple[action], slug], action === 'backup' ? 900_000 : 180_000);
      return r.ok && r.json ? send(res, 200, r.json) : fail(res, r.message.includes('no existe') ? 404 : 500, r.message);
    }
    if (action === 'license') {
      const lic = String(data.license_key || '').trim();
      if (!LICENSE_RE.test(lic)) return fail(res, 400, 'licencia con formato no válido');
      writeRequestFile(`${slug}.licencia`, lic);
      const r = await run(['licencia', slug], 180_000);
      return r.ok && r.json ? send(res, 200, r.json) : fail(res, r.message.includes('no existe') ? 404 : 500, r.message);
    }
    if (action === 'email') {
      const email = String(data.email || '').trim().toLowerCase();
      if (!EMAIL_RE.test(email)) return fail(res, 400, 'correo no válido');
      writeRequestFile(`${slug}.correo`, email);
      const r = await run(['correo', slug], 60_000);
      return r.ok && r.json ? send(res, 200, r.json) : fail(res, r.message.includes('no existe') ? 404 : r.message.includes('ya hay un usuario') ? 409 : 500, r.message);
    }
    if (action === 'access-link') {
      const type = data.type === 'magiclink' ? 'magiclink' : 'recovery';
      const r = await run(['enlace', slug, type], 30_000);
      return r.ok && r.json?.url ? send(res, 200, r.json) : fail(res, r.message.includes('no existe') ? 404 : 500, r.message || 'no se ha podido generar el enlace');
    }
  }

  return fail(res, 404, 'no existe');
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true });
  const chunks = [];
  let size = 0;
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX_BODY) { fail(res, 413, 'cuerpo demasiado grande'); req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    if (res.writableEnded) return;
    const body = Buffer.concat(chunks);
    const problem = verify(req, body);
    if (problem) return fail(res, 401, problem);
    route(req, res, body).catch((e) => {
      console.error(`${new Date().toISOString()} ${req.method} ${req.url}: ${e.stack || e.message}`);
      if (!res.writableEnded) fail(res, 500, 'error interno');
    });
  });
});

if (require.main === module) {
  server.listen(PORT, HOST, () => console.log(`Provisionador escuchando en ${HOST}:${PORT}`));
}

module.exports = { server, signingString, verify, validSlug };
