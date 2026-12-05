import { PdfService } from '../pdf.service';

// La librería del QR no se ejercita aquí: se comprueba aparte, leyendo el código ya pintado.
jest.mock('qrcode', () => ({ toDataURL: jest.fn(async (url: string) => `data:image/png;base64,QR(${url})`) }), { virtual: true });

const record = { emitter_nif: 'B12345674', invoice_number: 'FAC-2026-0001', invoice_date: '05-12-2026', total: '121.00', env: 'test' };
function setup(rec: any = record) {
  const uploads: { path: string; body: Buffer }[] = [];
  const updates: any[] = [];
  const sb: any = {
    from: (table: string) => ({
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: table === 'verifactu_records' ? rec : null }) }) }) }),
      update: (patch: any) => { updates.push(patch); return { eq: async () => ({ error: null }) }; },
    }),
    storage: { from: () => ({
      upload: async (path: string, body: Buffer) => { uploads.push({ path, body }); return { error: null }; },
      createSignedUrl: async (path: string) => ({ data: { signedUrl: `https://almacen.test/${path}?firma` } }),
    }) },
  };
  const svc = new PdfService({ get: () => undefined } as any, sb);
  // El motor de PDF no se lanza en las pruebas: devuelve el HTML con la cabecera de un PDF.
  (svc as any).renderPdf = async (html: string) => Buffer.from(`%PDF ${html}`);
  return { svc, uploads, updates };
}
const tenant = { id: 't1', name: 'Nombre de hoy SL', nif_cif: 'B00000000' };
const issued = {
  id: 'i1', type: 'invoice', invoice_kind: 'F1', invoice_number: 'FAC-2026-0001', status: 'sent', currency: 'EUR', created_at: '2026-12-01T10:00:00Z', issued_at: '2026-12-05T10:00:00Z',
  items: [{ description: 'Revisión', quantity: 1, unit_price: 100, subtotal: 100 }], subtotal: 100, tax_rate: 21, tax_amount: 21, total: 121, discount_amount: 0,
  tax_breakdown: [{ rate: 21, base: 100, amount: 21 }],
  issue_snapshot: { emitter: { name: 'Talleres Prueba SL', nif: 'B12345674' }, client: { name: 'Ana Cliente', nif: '12345678Z', country: 'ES' } },
  client: { name: 'Nombre cambiado después' },
};

describe('PDF de una factura emitida con Veri*factu', () => {
  it('lleva el QR tributario, la leyenda y los datos que tenía al emitirse, y queda fijado', async () => {
    const { svc, uploads, updates } = setup();
    await svc.generateAndStore(issued, tenant);
    const html = uploads[0].body.toString();
    expect(uploads[0].path).toBe('t1/emitidas/i1.pdf');
    expect(html).toContain('QR tributario:');
    expect(html).toContain('VERI*FACTU');
    expect(html).toContain('Factura verificable en la sede electrónica de la AEAT');
    expect(html).toContain('QR(https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=B12345674&amp;numserie=FAC-2026-0001'.replace('&amp;', '&'));
    expect(html).toContain('Talleres Prueba SL');
    expect(html).toContain('Ana Cliente');
    expect(html).not.toContain('Nombre de hoy SL');
    expect(html).not.toContain('Nombre cambiado después');
    expect(html).toContain('Fecha: 5/12/2026');
    expect(html).not.toContain('status-badge">');
    expect(updates[0]).toMatchObject({ issued_pdf_path: 't1/emitidas/i1.pdf' });
  });

  it('una vez fijado no se vuelve a generar', async () => {
    const { svc, uploads } = setup();
    const url = await svc.generateAndStore({ ...issued, issued_pdf_path: 't1/emitidas/i1.pdf' }, tenant);
    expect(uploads).toHaveLength(0);
    expect(url).toContain('t1/emitidas/i1.pdf');
  });

  it('una plantilla propia sin hueco para el QR lo lleva igualmente al principio', async () => {
    const { svc } = setup();
    const mark = await svc.verifactuMark(issued);
    const html = (svc as any).renderTemplate('<html><body class="x"><h1>{{doc_type}} {{invoice_number}}</h1></body></html>', issued, tenant, mark);
    expect(html).toMatch(/<body class="x"><div[^>]*>\s*<div[^>]*>\s*<div[^>]*>QR tributario:/);
    const placed = (svc as any).renderTemplate('<html><body><h1>{{invoice_number}}</h1>{{verifactu_qr}} {{verifactu_legend}}</body></html>', issued, tenant, mark);
    expect(placed).not.toContain('QR tributario:');
    expect(placed).toContain('alt="QR tributario"');
  });

  it('un borrador o una factura sin registro se pinta como siempre', async () => {
    const { svc, uploads, updates } = setup(null);
    await svc.generateAndStore({ ...issued, issued_at: null, issue_snapshot: null }, tenant);
    const html = uploads[0].body.toString();
    expect(uploads[0].path).toBe('t1/i1.pdf');
    expect(html).not.toContain('QR tributario');
    expect(html).toContain('Nombre de hoy SL');
    expect(html).toContain('IVA (21%)');
    expect(updates[0].issued_pdf_path).toBeUndefined();
  });
});
