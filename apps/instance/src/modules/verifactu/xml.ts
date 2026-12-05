/**
 * Mensajes del servicio web de la Agencia Tributaria (SOAP 1.1), construidos contra los esquemas
 * de docs/verifactu/oficial: SuministroLR.xsd, SuministroInformacion.xsd y RespuestaSuministro.xsd.
 * El orden de los elementos es el del esquema: no se puede cambiar.
 */
type Row = Record<string, any>;

export const NS_LR = 'https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroLR.xsd';
export const NS_SF = 'https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroInformacion.xsd';
/** Máximo de registros por envío (diseño de registro). */
export const MAX_PER_SEND = 1000;

/** Puntos de entrada del servicio (SistemaFacturacion.wsdl). Los certificados de sello van por otra máquina. */
export function endpoint(env: 'test' | 'prod', seal = false): string {
  const host = env === 'prod' ? (seal ? 'www10.agenciatributaria.gob.es' : 'www1.agenciatributaria.gob.es') : (seal ? 'prewww10.aeat.es' : 'prewww1.aeat.es');
  return `https://${host}/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP`;
}

const esc = (v: unknown) => String(v ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]!));
/** Elemento del espacio de nombres de los registros; sin valor no se escribe. */
const el = (name: string, value: unknown, max?: number) => {
  if (value === null || value === undefined || value === '') return '';
  const text = String(value);
  return `<sf:${name}>${esc(max ? text.slice(0, max) : text)}</sf:${name}>`;
};
const wrap = (name: string, inner: string) => (inner ? `<sf:${name}>${inner}</sf:${name}>` : '');

const idOtro = (id: Row) => wrap('IDOtro', el('CodigoPais', id.type === '02' ? null : id.country) + el('IDType', id.type) + el('ID', id.number, 20));
const person = (p: Row) => el('NombreRazon', p.name, 120) + (p.nif ? el('NIF', p.nif) : idOtro(p.id));

function chain(c: Row): string {
  return wrap('Encadenamiento', c?.first
    ? el('PrimerRegistro', 'S')
    : wrap('RegistroAnterior', el('IDEmisorFactura', c.emitter_nif) + el('NumSerieFactura', c.invoice_number) + el('FechaExpedicionFactura', c.invoice_date) + el('Huella', c.huella)));
}

function system(s: Row): string {
  const yn = (b: unknown) => (b ? 'S' : 'N');
  return wrap('SistemaInformatico',
    el('NombreRazon', s.producer_name, 120) + (s.producer_nif ? el('NIF', s.producer_nif) : idOtro(s.producer_id))
    + el('NombreSistemaInformatico', s.name, 30) + el('IdSistemaInformatico', s.id, 2) + el('Version', s.version, 50)
    + el('NumeroInstalacion', s.installation, 100) + el('TipoUsoPosibleSoloVerifactu', yn(s.only_verifactu))
    + el('TipoUsoPosibleMultiOT', yn(s.multi_taxpayer)) + el('IndicadorMultiplesOT', yn(s.several_taxpayers)));
}

/** Un tramo del desglose. Con IVA es S1; sin IVA depende del motivo (exenta, no sujeta o inversión del sujeto pasivo). */
function detail(l: Row): string {
  const head = el('Impuesto', l.tax ?? '01') + el('ClaveRegimen', l.regime ?? '01');
  const reason = String(l.reason ?? '');
  if (Number(l.rate) > 0 || !reason) {
    return wrap('DetalleDesglose', head + el('CalificacionOperacion', 'S1') + el('TipoImpositivo', l.rate) + el('BaseImponibleOimporteNoSujeto', l.base) + el('CuotaRepercutida', l.amount));
  }
  if (reason.startsWith('E')) return wrap('DetalleDesglose', head + el('OperacionExenta', reason) + el('BaseImponibleOimporteNoSujeto', l.base));
  if (reason === 'S2') return wrap('DetalleDesglose', head + el('CalificacionOperacion', 'S2') + el('TipoImpositivo', '0') + el('BaseImponibleOimporteNoSujeto', l.base) + el('CuotaRepercutida', '0.00'));
  return wrap('DetalleDesglose', head + el('CalificacionOperacion', reason) + el('BaseImponibleOimporteNoSujeto', l.base));   // N1, N2
}

/** RegistroAlta a partir de lo guardado en `verifactu_records.payload`. */
export function altaXml(p: Row): string {
  const rect = p.rectification;
  const ref = (name: string, list: Row[]) => (list?.length ? wrap(name === 'I' ? 'FacturasRectificadas' : 'FacturasSustituidas',
    list.map(f => wrap(name === 'I' ? 'IDFacturaRectificada' : 'IDFacturaSustituida', el('IDEmisorFactura', f.emitter_nif) + el('NumSerieFactura', f.number) + el('FechaExpedicionFactura', f.date))).join('')) : '');
  return wrap('RegistroAlta',
    el('IDVersion', '1.0')
    + wrap('IDFactura', el('IDEmisorFactura', p.emitter.nif) + el('NumSerieFactura', p.number) + el('FechaExpedicionFactura', p.date))
    + el('NombreRazonEmisor', p.emitter.name, 120)
    // Registro que corrige a uno anterior de la misma factura: rechazado (X) o aceptado con errores (N).
    + (p.subsanacion ? el('Subsanacion', 'S') + el('RechazoPrevio', p.subsanacion.previous === 'X' ? 'X' : 'N') : '')
    + el('TipoFactura', p.kind)
    + (rect ? el('TipoRectificativa', rect.type) + ref('I', rect.invoices) : '')
    + el('FechaOperacion', p.operation_date)
    + el('DescripcionOperacion', p.description, 500)
    + (p.recipient ? wrap('Destinatarios', wrap('IDDestinatario', person(p.recipient))) : '')
    + wrap('Desglose', (p.breakdown as Row[]).map(detail).join(''))
    + el('CuotaTotal', p.tax_total) + el('ImporteTotal', p.total)
    + chain(p.chain) + system(p.system)
    + el('FechaHoraHusoGenRegistro', p.generated_at) + el('TipoHuella', '01') + el('Huella', p.huella));
}

/** RegistroAnulacion a partir de lo guardado en `verifactu_records.payload`. */
export function anulacionXml(p: Row): string {
  return wrap('RegistroAnulacion',
    el('IDVersion', '1.0')
    + wrap('IDFactura', el('IDEmisorFacturaAnulada', p.emitter.nif) + el('NumSerieFacturaAnulada', p.number) + el('FechaExpedicionFacturaAnulada', p.date))
    + (p.subsanacion ? el('RechazoPrevio', 'S') : '')
    + chain(p.chain) + system(p.system)
    + el('FechaHoraHusoGenRegistro', p.generated_at) + el('TipoHuella', '01') + el('Huella', p.huella));
}

export interface SendItem { kind: 'alta' | 'anulacion'; payload: Row }

/** Petición completa: cabecera con el obligado a emitir y hasta mil registros, en el orden de la cadena. */
export function requestXml(emitter: { name: string; nif: string }, items: SendItem[]): string {
  if (!items.length || items.length > MAX_PER_SEND) throw new Error(`Un envío lleva entre 1 y ${MAX_PER_SEND} registros`);
  const body = items.map(i => `<sfLR:RegistroFactura>${i.kind === 'alta' ? altaXml(i.payload) : anulacionXml(i.payload)}</sfLR:RegistroFactura>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>`
    + `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:sfLR="${NS_LR}" xmlns:sf="${NS_SF}"><soapenv:Header/><soapenv:Body>`
    + `<sfLR:RegFactuSistemaFacturacion>`
    + wrap('Cabecera', wrap('ObligadoEmision', el('NombreRazon', emitter.name, 120) + el('NIF', emitter.nif))).replace(/^<sf:Cabecera>/, '<sfLR:Cabecera>').replace(/<\/sf:Cabecera>$/, '</sfLR:Cabecera>')
    + body
    + `</sfLR:RegFactuSistemaFacturacion></soapenv:Body></soapenv:Envelope>`;
}

// ── Respuesta ────────────────────────────────────────────────
export interface SendLine { number: string; operation: 'alta' | 'anulacion'; state: 'accepted' | 'accepted_with_errors' | 'rejected'; code: string | null; message: string | null; duplicate: string | null }
export interface SendResult {
  /** El servicio contestó con un error general (mensaje mal formado, certificado no válido…): no se procesó nada. */
  fault: string | null;
  state: 'ok' | 'partial' | 'failed' | null;
  csv: string | null;
  waitSeconds: number | null;
  lines: SendLine[];
}

const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
/** Texto del primer elemento con ese nombre, con cualquier prefijo. */
const text = (xml: string, name: string): string | null => {
  const m = new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>`).exec(xml);
  return m ? unesc(m[1].trim()) : null;
};
const blocks = (xml: string, name: string): string[] => xml.match(new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>[\\s\\S]*?</(?:[\\w.-]+:)?${name}>`, 'g')) ?? [];

/** Lee la respuesta del servicio (RespuestaRegFactuSistemaFacturacion o un Fault de SOAP). */
export function parseResponse(xml: string): SendResult {
  const fault = text(xml, 'faultstring');
  if (fault) return { fault, state: null, csv: null, waitSeconds: null, lines: [] };
  const envio = text(xml, 'EstadoEnvio');
  if (!envio) return { fault: 'Respuesta que no se entiende', state: null, csv: null, waitSeconds: null, lines: [] };
  const wait = Number(text(xml, 'TiempoEsperaEnvio'));
  const lines = blocks(xml, 'RespuestaLinea').map((b): SendLine => {
    const estado = text(b, 'EstadoRegistro');
    const dup = blocks(b, 'RegistroDuplicado')[0];
    return {
      number: text(b, 'NumSerieFactura') ?? text(b, 'NumSerieFacturaAnulada') ?? '',
      operation: text(b, 'TipoOperacion') === 'Anulacion' ? 'anulacion' : 'alta',
      state: estado === 'Correcto' ? 'accepted' : estado === 'AceptadoConErrores' ? 'accepted_with_errors' : 'rejected',
      code: text(b, 'CodigoErrorRegistro'), message: text(b, 'DescripcionErrorRegistro'),
      duplicate: dup ? text(dup, 'EstadoRegistroDuplicado') : null,
    };
  });
  return {
    fault: null, state: envio === 'Correcto' ? 'ok' : envio === 'ParcialmenteCorrecto' ? 'partial' : 'failed',
    csv: text(xml, 'CSV'), waitSeconds: Number.isFinite(wait) && wait > 0 ? wait : null, lines,
  };
}
