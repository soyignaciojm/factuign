#!/usr/bin/env node
/**
 * Applies SQL migrations to Supabase via the REST SQL API.
 * Uses service_role key to bypass RLS.
 * Usage: node db/apply-migrations.js
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

// Load env from apps/instance/.env
const envPath = path.join(__dirname, '../apps/instance/.env');
const env = Object.fromEntries(
  fs.readFileSync(envPath, 'utf8')
    .split('\n')
    .filter(l => l && !l.startsWith('#') && l.includes('='))
    .map(l => l.split('=').map((v, i) => i === 0 ? v.trim() : v.trim()))
);

const SUPABASE_URL = env.SUPABASE_URL;
const SERVICE_KEY  = env.SUPABASE_SERVICE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_KEY in .env');
  process.exit(1);
}

async function runSql(sql, label) {
  const url = new URL(`${SUPABASE_URL}/rest/v1/rpc/exec_sql`);
  // Use the pg meta API endpoint for running SQL
  const apiUrl = `${SUPABASE_URL.replace('https://', 'https://')}/pg/query`;

  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ query: sql });
    const parsedUrl = new URL(`${SUPABASE_URL}/rest/v1/`);

    const options = {
      hostname: parsedUrl.hostname,
      path: '/pg/query',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': SERVICE_KEY,
        'Authorization': `Bearer ${SERVICE_KEY}`,
        'Content-Length': Buffer.byteLength(body),
      },
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          console.log(`✅ ${label}`);
          resolve(JSON.parse(data || '{}'));
        } else {
          console.error(`❌ ${label} — HTTP ${res.statusCode}: ${data}`);
          reject(new Error(`HTTP ${res.statusCode}`));
        }
      });
    });

    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function main() {
  const migrationsDir = path.join(__dirname, 'migrations');
  const files = fs.readdirSync(migrationsDir)
    .filter(f => f.endsWith('.sql'))
    .sort();

  console.log(`\nApplying ${files.length} migration(s) to ${SUPABASE_URL}\n`);

  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    try {
      await runSql(sql, file);
    } catch (err) {
      console.error(`Migration ${file} failed:`, err.message);
      console.log('\n⚠️  Paste the SQL manually in Supabase SQL Editor:');
      console.log(`   ${SUPABASE_URL.replace('https://', 'https://').split('.')[0]}.supabase.com/project/_/sql`);
      process.exit(1);
    }
  }

  console.log('\n🎉 All migrations applied successfully!\n');
}

main().catch(console.error);
