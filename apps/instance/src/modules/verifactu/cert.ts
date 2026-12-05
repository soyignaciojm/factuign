import { BadRequestException } from '@nestjs/common';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';

/**
 * Certificado electrónico con el que la instalación se identifica ante la Agencia Tributaria.
 * El cliente sube su .p12/.pfx; aquí se abre con su contraseña y se guarda ya convertido (clave y
 * certificado en PEM) en un fichero que solo puede leer el programa. Ni el .p12 ni la contraseña
 * se conservan, y la clave no sale nunca por la API.
 */
export interface StoredCert {
  key: string; cert: string;
  subject: string; nif: string | null; issuer: string;
  valid_from: string; valid_to: string;
  /** Certificado de sello electrónico: entra por otro punto del servicio. */
  seal: boolean;
  uploaded_at: string;
}
export type CertInfo = Omit<StoredCert, 'key' | 'cert'> & { days_left: number; expired: boolean };

/** Carpeta de datos de la instalación (la única escribible en el contenedor): junto al fichero de entorno. */
export function certFile(): string {
  return join(dirname(resolve(process.cwd(), process.env.ENV_FILE || '.env')), 'verifactu', 'certificado.json');
}

const OID_SERIAL = '2.5.4.5', OID_ORG_ID = '2.5.4.97';

/** Abre un PKCS#12 (también los antiguos con cifrado RC2/3DES que Node ya no lee) y saca clave, certificado y titular. */
export function parseP12(file: Buffer, password: string, seal = false): StoredCert {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const forge = require('node-forge');
  let p12: any;
  try {
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.createBuffer(file.toString('binary'))), false, password ?? '');
  } catch (err: any) {
    if (/password|MAC could not be verified/i.test(String(err?.message))) throw new BadRequestException('La contraseña del certificado no es correcta.');
    throw new BadRequestException('El fichero no es un certificado .p12 o .pfx válido.');
  }
  const bags = (type: string) => (p12.getBags({ bagType: type })[type] ?? []) as any[];
  const keyBag = [...bags(forge.pki.oids.pkcs8ShroudedKeyBag), ...bags(forge.pki.oids.keyBag)].find(b => b.key);
  if (!keyBag) throw new BadRequestException('El certificado no trae su clave privada (o es de un tipo que no se admite). Expórtalo con la clave.');
  const certs = bags(forge.pki.oids.certBag).map(b => b.cert).filter(Boolean);
  const leaf = certs.find(c => c.publicKey?.n && keyBag.key.n && c.publicKey.n.equals(keyBag.key.n)) ?? certs[0];
  if (!leaf) throw new BadRequestException('El fichero no contiene ningún certificado.');

  const field = (c: any, t: string) => String((c.subject.getField(t) ?? c.subject.getField({ type: t }))?.value ?? '');
  const serial = field(leaf, OID_SERIAL), orgId = field(leaf, OID_ORG_ID), cn = field(leaf, 'CN');
  // Titular: persona jurídica (VATES-B12345678) o física (IDCES-12345678Z); en certificados antiguos va en el nombre.
  const nif = (/^VATES-?([0-9A-Z]{9})$/i.exec(orgId)?.[1] ?? /^(?:IDCES-?)?([0-9A-Z]{9})$/i.exec(serial)?.[1] ?? /\b([0-9XYZKLM][0-9]{7}[A-Z]|[A-HJNP-SUVW][0-9]{7}[0-9A-J])\b/.exec(cn.toUpperCase())?.[1] ?? null);
  return {
    key: forge.pki.privateKeyToPem(keyBag.key),
    cert: [leaf, ...certs.filter(c => c !== leaf)].map(c => forge.pki.certificateToPem(c)).join(''),
    subject: cn || field(leaf, 'O') || 'Certificado', nif: nif ? nif.toUpperCase() : null,
    issuer: String(leaf.issuer.getField('CN')?.value ?? leaf.issuer.getField('O')?.value ?? ''),
    valid_from: leaf.validity.notBefore.toISOString(), valid_to: leaf.validity.notAfter.toISOString(),
    seal, uploaded_at: new Date().toISOString(),
  };
}

export function saveCert(c: StoredCert, file = certFile()): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(c), { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
}
export function loadCert(file = certFile()): StoredCert | null {
  if (!existsSync(file)) return null;
  try { const c = JSON.parse(readFileSync(file, 'utf8')); return c?.key && c?.cert ? c : null; } catch { return null; }
}
export function removeCert(file = certFile()): void { if (existsSync(file)) unlinkSync(file); }

export function certInfo(c: StoredCert | null, now = new Date()): CertInfo | null {
  if (!c) return null;
  const { key: _k, cert: _c, ...rest } = c;
  const days = Math.floor((new Date(c.valid_to).getTime() - now.getTime()) / 86_400_000);
  return { ...rest, days_left: days, expired: new Date(c.valid_to).getTime() <= now.getTime() };
}
