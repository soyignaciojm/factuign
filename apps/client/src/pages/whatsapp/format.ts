/** Cifras con formato español. Sin dato (null, undefined, NaN, infinito) se pinta un guion, nunca «NaN» ni «undefined». */
export const DASH = '—';
const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** En español los millares de cuatro cifras no se separan por defecto («7020,00 €»): aquí siempre («7.020,00 €»). */
const fmt = (v: number, o: Intl.NumberFormatOptions = {}) => v.toLocaleString('es-ES', { ...o, useGrouping: 'always' } as Intl.NumberFormatOptions);

export function money(v: unknown, currency = 'EUR', digits = 2): string {
  if (!ok(v)) return DASH;
  try { return fmt(v, { style: 'currency', currency: /^[A-Z]{3}$/.test(currency) ? currency : 'EUR', minimumFractionDigits: digits, maximumFractionDigits: digits }); }
  catch { return `${fmt(v, { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${currency}`; }
}
/** Importes pequeños (el precio de un mensaje): hasta 4 decimales. */
export const moneyFine = (v: unknown, currency = 'EUR') => (ok(v) && v !== 0 && Math.abs(v) < 1 ? money(v, currency, Math.abs(v) < 0.1 ? 4 : 3) : money(v, currency));
/** Proporción 0–1 como porcentaje. */
export const pct = (rate: unknown) => (ok(rate) ? `${fmt(rate * 100, { maximumFractionDigits: 1 })} %` : DASH);
export const count = (v: unknown) => (ok(v) ? fmt(v) : DASH);
export const times = (v: unknown) => (ok(v) ? `× ${fmt(v, { maximumFractionDigits: v >= 100 ? 0 : 1 })}` : DASH);
export function hours(v: unknown): string {
  if (!ok(v)) return DASH;
  if (v < 1) return `${Math.max(1, Math.round(v * 60))} min`;
  if (v < 48) return `${fmt(v, { maximumFractionDigits: 1 })} h`;
  return `${fmt(v / 24, { maximumFractionDigits: 1 })} días`;
}
/** Texto de un campo numérico → número o null (acepta coma decimal). */
export function toNumber(text: string): number | null {
  const t = text.trim().replace(/\s/g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
