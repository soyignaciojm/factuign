#!/usr/bin/env node
/**
 * factuIGN — Setup Wizard
 * Instalación interactiva en un nuevo VPS.
 * Uso: node scripts/setup.js
 */

const readline = require('readline');
const fs       = require('fs');
const path     = require('path');
const https    = require('https');
const http     = require('http');
const { execSync, spawnSync } = require('child_process');

const ROOT    = path.join(__dirname, '..');
const ENV_PATH = path.join(ROOT, 'apps/instance/.env');

// ── colores ANSI sin dependencias ──────────────────────────────
const c = {
  reset: '\x1b[0m',  bold: '\x1b[1m',  dim: '\x1b[2m',
  green: '\x1b[32m', red: '\x1b[31m',  yellow: '\x1b[33m',
  cyan:  '\x1b[36m', blue: '\x1b[34m', white: '\x1b[37m',
  bgBlue: '\x1b[44m',
};
const ok   = (s) => `${c.green}✔${c.reset} ${s}`;
const err  = (s) => `${c.red}✖${c.reset} ${s}`;
const warn = (s) => `${c.yellow}⚠${c.reset}  ${s}`;
const info = (s) => `${c.cyan}ℹ${c.reset}  ${s}`;
const step = (s) => `\n${c.bold}${c.blue}▸${c.reset} ${c.bold}${s}${c.reset}`;

// ── readline helper ────────────────────────────────────────────
function createRl() {
  return readline.createInterface({ input: process.stdin, output: process.stdout });
}

async function ask(rl, question, defaultVal = '', secret = false) {
  return new Promise((resolve) => {
    const display = defaultVal
      ? `${question} ${c.dim}[${secret ? '••••••' : defaultVal}]${c.reset}: `
      : `${question}: `;

    if (secret) {
      process.stdout.write(display);
      const muted = { write: () => {} };
      const old = process.stdout.write.bind(process.stdout);
      // Simple secret input (no echo)
      let answer = '';
      rl.input.setRawMode?.(true);
      process.stdout.write('\x1b[8m'); // hide
      rl.question('', (a) => {
        process.stdout.write('\x1b[28m\n'); // show
        resolve(a || defaultVal);
      });
      rl.on('line', () => {});
    } else {
      rl.question(display, (answer) => {
        resolve(answer.trim() || defaultVal);
      });
    }
  });
}

async function askConfirm(rl, question) {
  return new Promise((resolve) => {
    rl.question(`${question} ${c.dim}[S/n]${c.reset}: `, (a) => {
      resolve(!a || a.toLowerCase() === 's' || a.toLowerCase() === 'y');
    });
  });
}

// ── validaciones en tiempo real ────────────────────────────────
function get(url, headers = {}) {
  return new Promise((resolve) => {
    const lib = url.startsWith('https') ? https : http;
    const req = lib.request(url, { method: 'GET', headers, timeout: 8000 }, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    req.on('error', () => resolve({ status: 0, body: '' }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: 'timeout' }); });
    req.end();
  });
}

async function testSupabase(url, serviceKey) {
  if (!url || !serviceKey) return false;
  const r = await get(`${url}/rest/v1/tenants?limit=0`, {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  });
  return r.status === 200 || r.status === 406; // 406 = table doesn't exist yet (OK)
}

async function testStripe(secretKey) {
  if (!secretKey || secretKey.length < 10) return false;
  const r = await get('https://api.stripe.com/v1/balance', {
    Authorization: `Bearer ${secretKey}`,
  });
  return r.status === 200;
}

async function testYCloud(apiKey) {
  if (!apiKey || apiKey.length < 8) return false;
  const r = await get('https://api.ycloud.com/v2/whatsapp/phoneNumbers', {
    'X-API-Key': apiKey,
  });
  return r.status === 200 || r.status === 403; // 403 = key ok but no perms
}

function testRedis(host = 'localhost', port = 6379) {
  try {
    const r = spawnSync('redis-cli', ['-h', host, '-p', String(port), 'ping'], { timeout: 3000 });
    return r.stdout?.toString().trim() === 'PONG';
  } catch {
    return false;
  }
}

function generateSecret(len = 48) {
  return require('crypto').randomBytes(len).toString('hex');
}

// ── aplicar migraciones vía Supabase CLI ───────────────────────
function applyMigrations(pat) {
  try {
    const env = { ...process.env, SUPABASE_ACCESS_TOKEN: pat };
    execSync('supabase db push --yes', {
      cwd: ROOT,
      env,
      stdio: 'pipe',
      timeout: 60000,
    });
    return true;
  } catch (e) {
    return false;
  }
}

// ── crear tenant y admin en Supabase ──────────────────────────
async function createTenantAndAdmin(config) {
  const { createClient } = require('@supabase/supabase-js');
  const admin = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Crear usuario admin en Supabase Auth
  const { data: authData, error: authErr } = await admin.auth.admin.createUser({
    email: config.ADMIN_EMAIL,
    password: config.ADMIN_PASSWORD,
    email_confirm: true,
    user_metadata: { role: 'admin', full_name: config.ADMIN_NAME },
  });
  if (authErr) throw new Error(`Auth: ${authErr.message}`);

  // 2. Crear el tenant
  const { data: tenant, error: tenantErr } = await admin
    .from('tenants')
    .insert({
      name:             config.COMPANY_NAME,
      nif_cif:          config.COMPANY_NIF,
      business_address: config.COMPANY_ADDRESS,
      phone:            config.COMPANY_PHONE,
      email:            config.COMPANY_EMAIL,
      currency:         config.CURRENCY || 'EUR',
    primary_color:    config.PRIMARY_COLOR || '#0ea5e9',
    secondary_color:  config.SECONDARY_COLOR || '#0f172a',
      invoice_prefix:   config.INVOICE_PREFIX || 'FAC',
      quote_prefix:     config.QUOTE_PREFIX || 'PRE',
    })
    .select('id')
    .single();
  if (tenantErr) throw new Error(`Tenant: ${tenantErr.message}`);

  // 3. Registrar usuario en tabla users con tenant_id
  const { error: userErr } = await admin.from('users').insert({
    id:        authData.user.id,
    tenant_id: tenant.id,
    email:     config.ADMIN_EMAIL,
    full_name: config.ADMIN_NAME,
    role:      'admin',
  });
  if (userErr) throw new Error(`Users table: ${userErr.message}`);

  // 4. Actualizar metadata del usuario con tenant_id
  await admin.auth.admin.updateUserById(authData.user.id, {
    user_metadata: { role: 'admin', full_name: config.ADMIN_NAME, tenantId: tenant.id },
  });

  return { tenantId: tenant.id, userId: authData.user.id };
}

// ── generar .env ───────────────────────────────────────────────
function writeEnv(config) {
  const content = `# =============================================
# factuIGN — Generated by setup wizard
# =============================================

# Supabase
SUPABASE_URL=${config.SUPABASE_URL}
SUPABASE_ANON_KEY=${config.SUPABASE_ANON_KEY}
SUPABASE_SERVICE_KEY=${config.SUPABASE_SERVICE_KEY}

# JWT (internal)
JWT_SECRET=${config.JWT_SECRET}
JWT_EXPIRY=15m
JWT_REFRESH_EXPIRY=7d

# Stripe (del negocio — para cobrar a sus clientes)
STRIPE_SECRET_KEY=${config.STRIPE_SECRET_KEY || ''}
STRIPE_PUBLISHABLE_KEY=${config.STRIPE_PUBLISHABLE_KEY || ''}
STRIPE_WEBHOOK_SECRET=${config.STRIPE_WEBHOOK_SECRET || ''}

# YCloud WhatsApp
YCLOUD_API_KEY=${config.YCLOUD_API_KEY || ''}
YCLOUD_BASE_URL=https://api.ycloud.com/v2

# Systeme.io
SYSTEME_IO_WEBHOOK_SECRET=${config.SYSTEME_IO_SECRET || ''}
SYSTEME_IO_API_KEY=${config.SYSTEME_IO_API_KEY || ''}

# Redis
REDIS_HOST=${config.REDIS_HOST || 'localhost'}
REDIS_PORT=${config.REDIS_PORT || '6379'}

# Server
NODE_ENV=production
PORT=${config.PORT || '4000'}
LOG_LEVEL=info
APP_URL=${config.APP_URL || 'http://localhost:4000'}

# CORS
ALLOWED_ORIGINS=${config.APP_URL || 'http://localhost:4000'}

# SMTP
SMTP_HOST=${config.SMTP_HOST || ''}
SMTP_PORT=${config.SMTP_PORT || '587'}
SMTP_USER=${config.SMTP_USER || ''}
SMTP_PASS=${config.SMTP_PASS || ''}
SMTP_FROM=${config.SMTP_FROM || config.COMPANY_EMAIL || ''}

# Empresa (para facturas y PDFs)
COMPANY_NAME=${config.COMPANY_NAME}
COMPANY_NIF=${config.COMPANY_NIF || ''}
COMPANY_ADDRESS=${config.COMPANY_ADDRESS || ''}
COMPANY_PHONE=${config.COMPANY_PHONE || ''}
COMPANY_EMAIL=${config.COMPANY_EMAIL || ''}
INVOICE_PREFIX=${config.INVOICE_PREFIX || 'FAC'}
QUOTE_PREFIX=${config.QUOTE_PREFIX || 'PRE'}
CURRENCY=${config.CURRENCY || 'EUR'}
TAX_RATE=${config.TAX_RATE || '21'}
`;
  fs.writeFileSync(ENV_PATH, content, 'utf8');
}

// ── WIZARD PRINCIPAL ───────────────────────────────────────────
async function main() {
  console.clear();
  console.log(`
${c.bgBlue}${c.bold}                                            ${c.reset}
${c.bgBlue}${c.bold}   factuIGN — Asistente de Instalación       ${c.reset}
${c.bgBlue}${c.bold}   Sistema Integral de Facturación           ${c.reset}
${c.bgBlue}${c.bold}                                            ${c.reset}
`);
  console.log(info('Este asistente configurará todo el sistema en este servidor.'));
  console.log(info('Puedes dejar vacíos los campos opcionales (los configuras después desde el panel).\n'));

  const rl  = createRl();
  const cfg = {};

  // ── PASO 1: Supabase ──────────────────────────────────────────
  console.log(step('1/7 — Base de datos (Supabase)'));
  console.log(c.dim + '   Crea un proyecto en https://supabase.com y copia las claves de Settings → API\n' + c.reset);

  let supabaseOk = false;
  while (!supabaseOk) {
    cfg.SUPABASE_URL        = await ask(rl, '   URL del proyecto', 'https://xxxx.supabase.co');
    cfg.SUPABASE_ANON_KEY   = await ask(rl, '   Anon Key (pública)');
    cfg.SUPABASE_SERVICE_KEY = await ask(rl, '   Service Role Key (privada)');

    process.stdout.write('   Verificando conexión...');
    supabaseOk = await testSupabase(cfg.SUPABASE_URL, cfg.SUPABASE_SERVICE_KEY);
    if (supabaseOk) {
      console.log('\r' + ok('Supabase conectado correctamente               '));
    } else {
      console.log('\r' + err('No se pudo conectar. Revisa la URL y las claves.'));
      const retry = await askConfirm(rl, '   ¿Intentar de nuevo?');
      if (!retry) break;
    }
  }

  // ── PASO 2: Empresa ───────────────────────────────────────────
  console.log(step('2/7 — Datos de la empresa'));

  cfg.COMPANY_NAME    = await ask(rl, '   Nombre de la empresa');
  cfg.COMPANY_NIF     = await ask(rl, '   CIF/NIF (opcional)');
  cfg.COMPANY_EMAIL   = await ask(rl, '   Email de contacto');
  cfg.COMPANY_PHONE   = await ask(rl, '   Teléfono (opcional)');
  cfg.COMPANY_ADDRESS = await ask(rl, '   Dirección fiscal (opcional)');
  cfg.INVOICE_PREFIX  = await ask(rl, '   Prefijo de facturas', 'FAC');
  cfg.QUOTE_PREFIX    = await ask(rl, '   Prefijo de presupuestos', 'PRE');
  cfg.CURRENCY        = await ask(rl, '   Moneda', 'EUR');
  cfg.TAX_RATE        = await ask(rl, '   IVA por defecto (%)', '21');
  cfg.PRIMARY_COLOR   = await ask(rl, '   Color primario (hex, ej: #0ea5e9)', '#0ea5e9');
  cfg.SECONDARY_COLOR = await ask(rl, '   Color secundario / fondo (hex, ej: #0f172a)', '#0f172a');

  // ── PASO 3: Admin inicial ─────────────────────────────────────
  console.log(step('3/7 — Usuario administrador inicial'));

  cfg.ADMIN_NAME     = await ask(rl, '   Nombre completo del admin');
  cfg.ADMIN_EMAIL    = await ask(rl, '   Email del admin');
  cfg.ADMIN_PASSWORD = await ask(rl, '   Contraseña (mín. 8 caracteres)');
  while (cfg.ADMIN_PASSWORD.length < 8) {
    console.log(err('La contraseña debe tener al menos 8 caracteres.'));
    cfg.ADMIN_PASSWORD = await ask(rl, '   Contraseña');
  }

  // ── PASO 4: Redis ─────────────────────────────────────────────
  console.log(step('4/7 — Redis (cola de mensajes)'));

  cfg.REDIS_HOST = await ask(rl, '   Host de Redis', 'localhost');
  cfg.REDIS_PORT = await ask(rl, '   Puerto de Redis', '6379');

  process.stdout.write('   Verificando Redis...');
  const redisOk = testRedis(cfg.REDIS_HOST, cfg.REDIS_PORT);
  if (redisOk) {
    console.log('\r' + ok('Redis disponible                          '));
  } else {
    console.log('\r' + warn('Redis no responde. Asegúrate de que esté instalado y corriendo.'));
    console.log(c.dim + '   Instalar: apt install redis-server && systemctl start redis\n' + c.reset);
  }

  // ── PASO 5: Stripe ────────────────────────────────────────────
  console.log(step('5/7 — Stripe (pagos)'));
  console.log(c.dim + '   Opcional ahora — puedes configurarlo después desde el panel de administración.\n' + c.reset);

  const configStripe = await askConfirm(rl, '   ¿Configurar Stripe ahora?');
  if (configStripe) {
    cfg.STRIPE_SECRET_KEY      = await ask(rl, '   Secret Key (sk_live_ o sk_test_)');
    cfg.STRIPE_PUBLISHABLE_KEY = await ask(rl, '   Publishable Key (pk_live_ o pk_test_)');
    cfg.STRIPE_WEBHOOK_SECRET  = await ask(rl, '   Webhook Secret (whsec_...) — opcional', '');

    if (cfg.STRIPE_SECRET_KEY) {
      process.stdout.write('   Verificando Stripe...');
      const stripeOk = await testStripe(cfg.STRIPE_SECRET_KEY);
      console.log('\r' + (stripeOk ? ok('Stripe conectado                          ') : warn('No se pudo verificar. Revisa la clave.')));
    }
  }

  // ── PASO 6: WhatsApp (YCloud) ─────────────────────────────────
  console.log(step('6/7 — WhatsApp — YCloud'));
  console.log(c.dim + '   Opcional ahora — configurable desde el panel después.\n' + c.reset);

  const configYCloud = await askConfirm(rl, '   ¿Configurar YCloud ahora?');
  if (configYCloud) {
    cfg.YCLOUD_API_KEY = await ask(rl, '   API Key de YCloud');
    if (cfg.YCLOUD_API_KEY) {
      process.stdout.write('   Verificando YCloud...');
      const yOk = await testYCloud(cfg.YCLOUD_API_KEY);
      console.log('\r' + (yOk ? ok('YCloud conectado                          ') : warn('No se pudo verificar. Revisa la clave.')));
    }
  }

  // ── PASO 7: Extras ────────────────────────────────────────────
  console.log(step('7/7 — Integraciones adicionales'));
  console.log(c.dim + '   Systeme.io y SMTP también son configurables desde el panel después.\n' + c.reset);

  const configExtras = await askConfirm(rl, '   ¿Configurar Systeme.io / SMTP ahora?');
  if (configExtras) {
    console.log('\n   ' + c.dim + 'Systeme.io:' + c.reset);
    cfg.SYSTEME_IO_API_KEY = await ask(rl, '   API Key de Systeme.io');
    cfg.SYSTEME_IO_SECRET  = await ask(rl, '   Webhook Secret de Systeme.io');

    console.log('\n   ' + c.dim + 'SMTP (notificaciones por email):' + c.reset);
    cfg.SMTP_HOST = await ask(rl, '   Host SMTP', 'smtp.gmail.com');
    cfg.SMTP_PORT = await ask(rl, '   Puerto SMTP', '587');
    cfg.SMTP_USER = await ask(rl, '   Usuario SMTP');
    cfg.SMTP_PASS = await ask(rl, '   Contraseña SMTP');
    cfg.SMTP_FROM = await ask(rl, '   Email remitente', cfg.COMPANY_EMAIL);
  }

  // URL y puerto de la app
  cfg.PORT    = await ask(rl, '\n   Puerto del servidor', '4000');
  cfg.APP_URL = await ask(rl, '   URL pública de la app (para PDFs y links de pago)', `http://localhost:${cfg.PORT}`);

  cfg.JWT_SECRET = generateSecret();

  rl.close();

  // ── RESUMEN ───────────────────────────────────────────────────
  console.log(`\n${c.bold}═══════════════════════════════════════════${c.reset}`);
  console.log(`${c.bold} Resumen de la instalación${c.reset}`);
  console.log(`${c.bold}═══════════════════════════════════════════${c.reset}`);
  console.log(`  Empresa:      ${cfg.COMPANY_NAME}`);
  console.log(`  Admin:        ${cfg.ADMIN_EMAIL}`);
  console.log(`  Supabase:     ${cfg.SUPABASE_URL}`);
  console.log(`  Redis:        ${cfg.REDIS_HOST}:${cfg.REDIS_PORT}`);
  console.log(`  Stripe:       ${cfg.STRIPE_SECRET_KEY ? '✔ configurado' : c.dim + 'pendiente' + c.reset}`);
  console.log(`  YCloud:       ${cfg.YCLOUD_API_KEY ? '✔ configurado' : c.dim + 'pendiente' + c.reset}`);
  console.log(`  Systeme.io:   ${cfg.SYSTEME_IO_API_KEY ? '✔ configurado' : c.dim + 'pendiente' + c.reset}`);
  console.log(`  App URL:      ${cfg.APP_URL}`);
  console.log(`${c.bold}═══════════════════════════════════════════${c.reset}\n`);

  // ── EJECUTAR ──────────────────────────────────────────────────
  console.log(`${c.bold}▸ Generando .env...${c.reset}`);
  writeEnv(cfg);
  console.log(ok('.env generado en apps/instance/.env'));

  // Migraciones
  console.log(`\n${c.bold}▸ Aplicando migraciones en Supabase...${c.reset}`);
  const migOk = applyMigrations(process.env.SUPABASE_ACCESS_TOKEN || '');
  if (migOk) {
    console.log(ok('Migraciones aplicadas'));
  } else {
    console.log(warn('No se pudieron aplicar migraciones automáticamente.'));
    console.log(info('Ejecuta manualmente: SUPABASE_ACCESS_TOKEN=<tu-pat> supabase db push --yes'));
  }

  // Tenant y admin
  if (supabaseOk) {
    console.log(`\n${c.bold}▸ Creando tenant y usuario admin...${c.reset}`);
    try {
      const { tenantId, userId } = await createTenantAndAdmin(cfg);
      console.log(ok(`Tenant creado: ${tenantId}`));
      console.log(ok(`Admin creado:  ${userId}`));
    } catch (e) {
      console.log(err(`Error: ${e.message}`));
      console.log(info('Puedes crear el admin manualmente desde el panel de Supabase Auth.'));
    }
  }

  console.log(`
${c.green}${c.bold}════════════════════════════════════════════${c.reset}
${c.green}${c.bold} ✔  Instalación completada                   ${c.reset}
${c.green}${c.bold}════════════════════════════════════════════${c.reset}

  Para iniciar la app:
  ${c.cyan}  pm2 start apps/instance/dist/main.js --name factuign${c.reset}
  ${c.cyan}  # o en Docker:${c.reset}
  ${c.cyan}  docker-compose -f docker/docker-compose.yml up -d${c.reset}

  Panel de administración:
  ${c.cyan}  ${cfg.APP_URL}${c.reset}

  Las integraciones pendientes (Stripe, YCloud, etc.) se
  configuran desde ${c.bold}Ajustes → Integraciones${c.reset} en el panel.
`);
}

main().catch((e) => {
  console.error('\n' + err('Error fatal: ' + e.message));
  process.exit(1);
});
