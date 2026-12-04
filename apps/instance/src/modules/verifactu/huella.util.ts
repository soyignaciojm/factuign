import { createHash } from 'crypto';

/**
 * Huella de los registros de facturación, según «Veri-Factu_especificaciones_huella_hash_registros»
 * (v0.1.2, en docs/verifactu/oficial): SHA-256 de `campo=valor&campo=valor…` en UTF-8, en
 * hexadecimal y mayúsculas. Un campo sin valor se escribe `campo=`.
 */
function sha256(pairs: [string, unknown][]): string {
  const text = pairs.map(([k, v]) => `${k}=${String(v ?? '').trim()}`).join('&');
  return createHash('sha256').update(text, 'utf8').digest('hex').toUpperCase();
}

export interface AltaHashInput { emitterNif: string; number: string; date: string; kind: string; taxTotal: string; total: string; previous: string | null; generatedAt: string }
export function huellaAlta(i: AltaHashInput): string {
  return sha256([
    ['IDEmisorFactura', i.emitterNif], ['NumSerieFactura', i.number], ['FechaExpedicionFactura', i.date], ['TipoFactura', i.kind],
    ['CuotaTotal', i.taxTotal], ['ImporteTotal', i.total], ['Huella', i.previous ?? ''], ['FechaHoraHusoGenRegistro', i.generatedAt],
  ]);
}

export interface AnulacionHashInput { emitterNif: string; number: string; date: string; previous: string | null; generatedAt: string }
export function huellaAnulacion(i: AnulacionHashInput): string {
  return sha256([
    ['IDEmisorFacturaAnulada', i.emitterNif], ['NumSerieFacturaAnulada', i.number], ['FechaExpedicionFacturaAnulada', i.date],
    ['Huella', i.previous ?? ''], ['FechaHoraHusoGenRegistro', i.generatedAt],
  ]);
}

/** Importe como lo pide el esquema: punto decimal y dos decimales. */
export function amount(n: number): string { return (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2); }

/** Fecha DD-MM-AAAA en la hora de la península (la de expedición de la factura). */
export function fechaEs(date: Date | string): string {
  const p = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date(date));
  const g = (t: string) => p.find(x => x.type === t)!.value;
  return `${g('day')}-${g('month')}-${g('year')}`;
}

/** Instante con huso de la península, sin milisegundos: 2024-01-01T19:20:30+01:00. */
export function fechaHoraHuso(date: Date | string): string {
  const d = new Date(date);
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset' }).formatToParts(d);
  const g = (t: string) => p.find(x => x.type === t)!.value;
  const offset = (g('timeZoneName').replace('GMT', '') || '+00:00');
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}:${g('second')}${offset}`;
}

/**
 * Dirección del código QR (especificación v0.5.0): solo nif, numserie, fecha e importe, con
 * codificación de URL en UTF-8.
 */
export function qrUrl(env: 'test' | 'prod', i: { emitterNif: string; number: string; date: string; total: string }): string {
  const host = env === 'prod' ? 'https://www2.agenciatributaria.gob.es' : 'https://prewww2.aeat.es';
  const e = encodeURIComponent;
  return `${host}/wlpl/TIKE-CONT/ValidarQR?nif=${e(i.emitterNif)}&numserie=${e(i.number)}&fecha=${e(i.date)}&importe=${e(i.total)}`;
}
