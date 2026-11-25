#!/usr/bin/env node
/**
 * Genera el par de claves RS256 para el sistema de licencias.
 * Ejecutar UNA SOLA VEZ al configurar el control-plane.
 * 
 * Uso: node scripts/generate-license-keys.js
 */
const { generateKeyPairSync } = require('crypto');
const { writeFileSync, readFileSync, existsSync } = require('fs');
const path = require('path');

console.log('\n🔑 Generando par de claves RS256 para licencias...\n');

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding:  { type: 'spki',  format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

// Guardar archivos PEM
writeFileSync(path.join(__dirname, '../keys/license-private.pem'), privateKey);
writeFileSync(path.join(__dirname, '../keys/license-public.pem'), publicKey);

// Mostrar en formato para .env (una sola línea con \n escapados)
const prvEnv = privateKey.replace(/\n/g, '\\n');
const pubEnv = publicKey.replace(/\n/g, '\\n');

console.log('✅ Claves generadas en keys/');
console.log('\n📋 Añade esto al .env del CONTROL-PLANE:');
console.log('─'.repeat(60));
console.log(`LICENSE_PRIVATE_KEY="${prvEnv}"`);
console.log('─'.repeat(60));
console.log('\n📋 Añade esto al .env de CADA INSTANCIA:');
console.log('─'.repeat(60));
console.log(`LICENSE_PUBLIC_KEY="${pubEnv}"`);
console.log('─'.repeat(60));
console.log('\n⚠️  GUARDA LA CLAVE PRIVADA EN LUGAR SEGURO. Si la pierdes, no podrás emitir licencias.\n');
