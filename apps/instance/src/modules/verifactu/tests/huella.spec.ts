import { huellaAlta, huellaAnulacion, fechaEs, fechaHoraHuso, qrUrl, amount } from '../huella.util';
import { isValidSpanishNif, normalizeNif, totalsByLine, verifactuSettings } from '../fiscal.util';

// Ejemplos oficiales de la especificación de la huella (v0.1.2, apartado 6).
describe('huella de los registros (ejemplos oficiales de la Agencia Tributaria)', () => {
  const H1 = '3C464DAF61ACB827C65FDA19F352A4E3BDC2C640E9E9FC4CC058073F38F12F60';
  const H2 = 'F7B94CFD8924EDFF273501B01EE5153E4CE8F259766F88CF6ACB8935802A2B97';
  const H3 = '177547C0D57AC74748561D054A9CEC14B4C4EA23D1BEFD6F2E69E3A388F90C68';

  it('caso 1: primer registro de alta', () => {
    expect(huellaAlta({ emitterNif: '89890001K', number: '12345678/G33', date: '01-01-2024', kind: 'F1', taxTotal: '12.35', total: '123.45', previous: null, generatedAt: '2024-01-01T19:20:30+01:00' })).toBe(H1);
  });
  it('caso 2: alta encadenada con la anterior', () => {
    expect(huellaAlta({ emitterNif: '89890001K', number: '12345679/G34', date: '01-01-2024', kind: 'F1', taxTotal: '12.35', total: '123.45', previous: H1, generatedAt: '2024-01-01T19:20:35+01:00' })).toBe(H2);
  });
  it('caso 3: anulación encadenada', () => {
    expect(huellaAnulacion({ emitterNif: '89890001K', number: '12345679/G34', date: '01-01-2024', previous: H2, generatedAt: '2024-01-01T19:20:40+01:00' })).toBe(H3);
  });
  it('los espacios al inicio y al final de un valor no cuentan', () => {
    expect(huellaAlta({ emitterNif: ' 89890001K ', number: '  12345678/G33 ', date: '01-01-2024', kind: 'F1', taxTotal: '12.35', total: '123.45', previous: '', generatedAt: '2024-01-01T19:20:30+01:00' })).toBe(H1);
  });
});

describe('fechas e importes del registro', () => {
  it('fecha e instante en la hora de la península, en invierno y en verano', () => {
    expect(fechaEs('2024-01-01T18:20:30Z')).toBe('01-01-2024');
    expect(fechaHoraHuso('2024-01-01T18:20:30Z')).toBe('2024-01-01T19:20:30+01:00');
    expect(fechaHoraHuso('2026-07-15T22:30:05.900Z')).toBe('2026-07-16T00:30:05+02:00');
    expect(fechaEs('2026-12-31T23:30:00Z')).toBe('01-01-2027'); // ya es el día siguiente en España
  });
  it('importes con punto y dos decimales', () => {
    expect(amount(123.1)).toBe('123.10'); expect(amount(-121)).toBe('-121.00'); expect(amount(1.005)).toBe('1.01');
  });
});

describe('dirección del código QR (ejemplo oficial)', () => {
  it('codifica los parámetros', () => {
    expect(qrUrl('test', { emitterNif: '89890001K', number: '12345678&G33', date: '01-01-2024', total: '241.4' }))
      .toBe('https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=89890001K&numserie=12345678%26G33&fecha=01-01-2024&importe=241.4');
    expect(qrUrl('prod', { emitterNif: '89890001K', number: 'F-2026-0001', date: '05-12-2026', total: '121.00' }))
      .toBe('https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQR?nif=89890001K&numserie=F-2026-0001&fecha=05-12-2026&importe=121.00');
  });
});

describe('NIF español', () => {
  it('acepta DNI, NIE y NIF de sociedad con su control, escritos de cualquier forma', () => {
    for (const ok of ['12345678Z', '12.345.678-z', 'X1234567L', 'Y0000000Z', 'A58818501', 'ES A58818501', 'B65410011', 'Q2826000H', 'P2807900B']) expect(isValidSpanishNif(ok)).toBe(true);
    expect(normalizeNif('es-b 65.410.011')).toBe('B65410011');
  });
  it('rechaza los que no cuadran', () => {
    for (const bad of ['', '12345678A', 'X1234567A', 'A58818502', 'B6541001', '38-4386017', 'ABCDEFGHI', null]) expect(isValidSpanishNif(bad)).toBe(false);
  });
});

describe('desglose de IVA por línea', () => {
  it('agrupa por tipo y suma cuotas', () => {
    const t = totalsByLine([{ quantity: 2, unit_price: 500, tax_rate: 21 }, { quantity: 1, unit_price: 100, tax_rate: 10 }, { quantity: 1, unit_price: 50, tax_rate: 0 }], 21, 0, 'E1');
    expect(t.tax_breakdown).toEqual([{ rate: 21, base: 1000, amount: 210 }, { rate: 10, base: 100, amount: 10 }, { rate: 0, base: 50, amount: 0, reason: 'E1' }]);
    expect(t).toMatchObject({ subtotal: 1150, tax_amount: 220, total: 1370 });
  });
  it('las líneas sin tipo propio usan el del documento', () => {
    expect(totalsByLine([{ quantity: 1, unit_price: 100 }], 21, 0)).toMatchObject({ tax_amount: 21, total: 121 });
  });
  it('el descuento rebaja la base de cada tipo en proporción, y nunca más que el importe', () => {
    const t = totalsByLine([{ quantity: 1, unit_price: 800, tax_rate: 21 }, { quantity: 1, unit_price: 200, tax_rate: 10 }], 21, 100);
    expect(t.tax_breakdown).toEqual([{ rate: 21, base: 720, amount: 151.2 }, { rate: 10, base: 180, amount: 18 }]);
    expect(t.total).toBe(1069.2);
    expect(totalsByLine([{ quantity: 1, unit_price: 100, tax_rate: 21 }], 21, 999).total).toBe(0);
  });
  it('una rectificativa (líneas en negativo) conserva su signo', () => {
    expect(totalsByLine([{ quantity: 1, unit_price: -100, tax_rate: 21 }], 21, 0)).toMatchObject({ subtotal: -100, tax_amount: -21, total: -121 });
  });
});

describe('ajustes de la instalación', () => {
  it('nace apagado y en el entorno de pruebas', () => {
    expect(verifactuSettings(null)).toEqual({ enabled: false, env: 'test' });
    expect(verifactuSettings({ verifactu: { enabled: 'true' } }).enabled).toBe(false);
    expect(verifactuSettings({ verifactu: { enabled: true, env: 'prod' } })).toEqual({ enabled: true, env: 'prod' });
  });
});
