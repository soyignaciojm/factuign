/**
 * Reglas fiscales que no dependen de la base de datos: ajustes de Veri*factu de la instalación,
 * validación del NIF español y cálculo del desglose de IVA de una factura.
 */

export interface VerifactuSettings {
  /** Apagado: el programa factura como siempre. Encendido: se aplican las reglas del reglamento. */
  enabled: boolean;
  /** Entorno de la Agencia Tributaria al que se envía. */
  env: 'test' | 'prod';
}

export function verifactuSettings(tenant: { verifactu?: any } | null | undefined): VerifactuSettings {
  const v = (tenant?.verifactu ?? {}) as Record<string, unknown>;
  return { enabled: v.enabled === true, env: v.env === 'prod' ? 'prod' : 'test' };
}

// ── NIF ──────────────────────────────────────────────────────
const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';
const CIF_CONTROL = 'JABCDEFGHI';

export function normalizeNif(value: unknown): string {
  return String(value ?? '').toUpperCase().replace(/[\s.\-_/]/g, '').replace(/^ES(?=[0-9A-Z]{9}$)/, '');
}

/** NIF español válido: DNI, NIE o NIF de persona jurídica (antiguo CIF), con su carácter de control. */
export function isValidSpanishNif(value: unknown): boolean {
  const nif = normalizeNif(value);
  if (!/^[0-9A-Z]{9}$/.test(nif)) return false;
  // DNI y los NIF de persona física K, L, M
  if (/^[0-9]{8}[A-Z]$/.test(nif)) return DNI_LETTERS[Number(nif.slice(0, 8)) % 23] === nif[8];
  if (/^[XYZ][0-9]{7}[A-Z]$/.test(nif)) {
    const n = Number('XYZ'.indexOf(nif[0]) + nif.slice(1, 8));
    return DNI_LETTERS[n % 23] === nif[8];
  }
  if (/^[ABCDEFGHJKLMNPQRSUVW][0-9]{7}[0-9A-J]$/.test(nif)) {
    const digits = nif.slice(1, 8);
    let sum = 0;
    for (let i = 0; i < 7; i++) {
      const d = Number(digits[i]);
      if (i % 2 === 0) { const x = d * 2; sum += Math.floor(x / 10) + (x % 10); } else sum += d;
    }
    const control = (10 - (sum % 10)) % 10;
    const last = nif[8];
    if ('KLM'.includes(nif[0])) return DNI_LETTERS[Number(digits) % 23] === last || CIF_CONTROL[control] === last;
    if ('PQRSNW'.includes(nif[0])) return CIF_CONTROL[control] === last;      // siempre letra
    if ('ABEH'.includes(nif[0])) return String(control) === last;             // siempre número
    return String(control) === last || CIF_CONTROL[control] === last;
  }
  return false;
}

// ── Tipos de factura y de identificación (listas del diseño de registro) ──
/** F1 completa · F2 simplificada · R1–R5 rectificativas (L2 del diseño de registro). */
export const INVOICE_KINDS = ['F1', 'F2', 'R1', 'R2', 'R3', 'R4', 'R5'] as const;
export type InvoiceKind = typeof INVOICE_KINDS[number];
/** Identificación de quien no tiene NIF español (L7): 02 NIF-IVA, 03 pasaporte, 04 documento del país, 05 certificado de residencia, 06 otro, 07 no censado. */
export const ID_TYPES = ['02', '03', '04', '05', '06', '07'] as const;
/**
 * Por qué una línea va sin IVA: exenta (E1–E6, L10) o no sujeta (N1, N2), o sujeta con inversión
 * del sujeto pasivo (S2). Una línea con IVA es siempre S1.
 */
export const ZERO_TAX_REASONS = ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'N1', 'N2', 'S2'] as const;
export type ZeroTaxReason = typeof ZERO_TAX_REASONS[number];

// ── Desglose de IVA ──────────────────────────────────────────
export interface TaxLine { rate: number; base: number; amount: number; reason?: ZeroTaxReason }
export interface Totals { subtotal: number; tax_amount: number; total: number; tax_breakdown: TaxLine[] }

const r2 = (n: number) => +(Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2);

/**
 * Totales con el IVA de cada línea. El descuento de cabecera rebaja la base de cada tipo en
 * proporción (un descuento reduce la base imponible, no el total con IVA).
 * `fallbackRate` es el tipo del documento, para las líneas que no traen el suyo.
 */
export function totalsByLine(items: { quantity: number; unit_price: number; tax_rate?: number | null }[], fallbackRate: number, discount: number, zeroReason?: ZeroTaxReason | null): Totals {
  const gross = items.reduce((a, i) => a + i.quantity * i.unit_price, 0);
  // El descuento nunca supera el importe (ni cambia su signo en una rectificativa).
  const disc = gross >= 0 ? Math.min(Math.max(0, discount), gross) : 0;
  const factor = gross !== 0 ? (gross - disc) / gross : 1;
  const byRate = new Map<number, number>();
  for (const i of items) {
    const rate = Number.isFinite(Number(i.tax_rate)) && i.tax_rate != null ? Number(i.tax_rate) : fallbackRate;
    byRate.set(rate, (byRate.get(rate) ?? 0) + i.quantity * i.unit_price * factor);
  }
  const tax_breakdown: TaxLine[] = [...byRate.entries()].sort((a, b) => b[0] - a[0]).map(([rate, base]) => ({
    rate, base: r2(base), amount: r2(r2(base) * rate / 100), ...(rate === 0 && zeroReason ? { reason: zeroReason } : {}),
  }));
  const base = r2(tax_breakdown.reduce((a, l) => a + l.base, 0));
  const tax_amount = r2(tax_breakdown.reduce((a, l) => a + l.amount, 0));
  return { subtotal: r2(gross), tax_amount, total: r2(base + tax_amount), tax_breakdown };
}
