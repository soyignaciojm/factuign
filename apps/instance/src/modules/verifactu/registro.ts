import type { SupabaseClient } from '@supabase/supabase-js';
import { ID_TYPES, INVOICE_KINDS, ZERO_TAX_REASONS, isValidSpanishNif, normalizeNif, totalsByLine, type InvoiceKind, type Totals } from './fiscal.util';
import { amount, fechaEs, fechaHoraHuso, huellaAlta, huellaAnulacion, qrUrl } from './huella.util';
import { sistemaDe } from './sistema';

/**
 * Registros de facturación: qué tiene que cumplir una factura para emitirse, qué se guarda de ella
 * y cómo se añade a la cadena. Sin dependencias de Nest: lo usan el servicio de facturas y el de envío.
 */

/** Tipos de IVA que admite la Agencia Tributaria (validaciones v1.2.2). */
export const TAX_RATES = [0, 2, 4, 5, 7.5, 10, 21];
/** Una factura simplificada no pasa de este importe. */
export const SIMPLIFIED_MAX = 3000;

type Row = Record<string, any>;
export interface ChainHead { seq: number; huella: string | null; emitter_nif?: string; invoice_number?: string; invoice_date?: string }

export function kindOf(invoice: Row): InvoiceKind {
  return (INVOICE_KINDS as readonly string[]).includes(invoice.invoice_kind) ? invoice.invoice_kind : 'F1';
}
export const isRectification = (kind: string) => kind.startsWith('R');
/** F2 y R5 (rectificativa de simplificada) no identifican al destinatario. */
const needsRecipient = (kind: string) => kind !== 'F2' && kind !== 'R5';

export function recipientName(client: Row | null | undefined): string {
  return String(client?.billing_name || client?.company || client?.name || '').trim();
}

/** Totales de una factura con las reglas de Veri*factu (IVA por línea, descuento en la base). */
export function totalsOf(invoice: Row): Totals {
  return totalsByLine(invoice.items ?? [], Number(invoice.tax_rate ?? 0), Number(invoice.discount_amount ?? 0), invoice.zero_tax_reason);
}

/** Lo que le falta a una factura para poder emitirse. Lista vacía = se puede emitir. */
export function issueProblems(tenant: Row, invoice: Row, client: Row | null): string[] {
  const out: string[] = [];
  const kind = kindOf(invoice);
  if ((tenant.country ?? 'ES') !== 'ES') out.push('La empresa emisora tiene que estar en España.');
  if (!String(tenant.name ?? '').trim()) out.push('Falta el nombre o razón social de tu empresa (Configuración → Empresa).');
  if (!isValidSpanishNif(tenant.nif_cif)) out.push('El NIF de tu empresa falta o no es válido (Configuración → Empresa).');
  if ((invoice.currency ?? 'EUR') !== 'EUR') out.push('La factura tiene que estar en euros.');

  const items: Row[] = invoice.items ?? [];
  if (!items.length) out.push('La factura no tiene ninguna línea.');
  if (items.some(i => !String(i.description ?? '').trim())) out.push('Hay líneas sin descripción.');
  const t = totalsOf(invoice);
  const badRate = t.tax_breakdown.find(l => !TAX_RATES.includes(l.rate));
  if (badRate) out.push(`El tipo de IVA ${badRate.rate} % no está admitido (${TAX_RATES.join(', ')}).`);
  if (t.tax_breakdown.some(l => l.rate === 0) && !(ZERO_TAX_REASONS as readonly string[]).includes(invoice.zero_tax_reason)) {
    out.push('Hay líneas sin IVA: indica el motivo (exenta, no sujeta o inversión del sujeto pasivo).');
  }
  if (isRectification(kind)) {
    if (!invoice.converted_from_id) out.push('La rectificativa no indica qué factura rectifica.');
  } else if (t.total < 0) out.push('Una factura no puede tener importe negativo: para devolver se hace una rectificativa.');
  if (kind === 'F2' && Math.abs(t.total) > SIMPLIFIED_MAX) out.push(`Una factura simplificada no puede pasar de ${SIMPLIFIED_MAX} €.`);

  if (needsRecipient(kind)) {
    if (!client) out.push('La factura no tiene cliente.');
    else {
      if (!recipientName(client)) out.push('Falta el nombre o razón social del cliente.');
      const country = String(client.country || 'ES').toUpperCase();
      const idType = client.id_type || null;
      if (!idType) {
        if (country !== 'ES') out.push('El cliente no es de España: indica en su ficha el tipo de identificación (NIF-IVA, pasaporte…).');
        else if (!isValidSpanishNif(client.nif_cif)) out.push('El NIF del cliente falta o no es válido.');
      } else {
        if (!(ID_TYPES as readonly string[]).includes(idType)) out.push('El tipo de identificación del cliente no es válido.');
        if (!String(client.nif_cif ?? '').trim()) out.push('Falta el número de identificación del cliente.');
        if (country === 'ES' && !['03', '07'].includes(idType)) out.push('Un cliente de España se identifica con su NIF (o con pasaporte si no lo tiene).');
        if (!/^[A-Z]{2}$/.test(country)) out.push('Falta el país del cliente.');
      }
    }
  }
  return out;
}

/** Datos fiscales de emisor y cliente tal como eran al emitir: es lo que enseña la factura para siempre. */
export function snapshotOf(tenant: Row, client: Row | null) {
  return {
    emitter: { name: tenant.name, nif: normalizeNif(tenant.nif_cif), address: tenant.business_address ?? null, country: tenant.country ?? 'ES', email: tenant.email ?? null, phone: tenant.phone ?? null },
    client: client ? {
      name: recipientName(client), nif: client.id_type ? String(client.nif_cif ?? '').trim() : normalizeNif(client.nif_cif), id_type: client.id_type ?? null,
      address: client.address ?? null, city: client.city ?? null, postal_code: client.postal_code ?? null, country: String(client.country || 'ES').toUpperCase(), email: client.email ?? null,
    } : null,
  };
}

const description = (invoice: Row) => {
  const text = (invoice.items ?? []).map((i: Row) => String(i.description ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join('; ');
  return (text || 'Factura').slice(0, 500);
};
const chainOf = (head: ChainHead) => head.seq > 0
  ? { first: false, emitter_nif: head.emitter_nif, invoice_number: head.invoice_number, invoice_date: head.invoice_date, huella: head.huella }
  : { first: true };

export interface AltaInput {
  tenant: Row; invoice: Row; client: Row | null; original?: Row | null; head: ChainHead; now: Date; env: 'test' | 'prod'; status: string;
  /**
   * Registro que corrige a otro de la misma factura: 'X' si la Agencia Tributaria lo rechazó,
   * 'N' si lo aceptó con errores. Lleva la fecha de expedición original, no la de hoy.
   */
  fix?: { previous: 'X' | 'N'; date: string };
}
/** Registro de alta de una factura y los datos con los que la factura queda emitida. */
export function buildAlta(i: AltaInput) {
  const kind = kindOf(i.invoice);
  const totals = totalsOf(i.invoice);
  const snapshot = snapshotOf(i.tenant, needsRecipient(kind) ? i.client : null);
  const nif = snapshot.emitter.nif;
  const date = i.fix?.date ?? fechaEs(i.now);
  const generatedAt = fechaHoraHuso(i.now);
  const taxTotal = amount(totals.tax_amount), total = amount(totals.total);
  const huella = huellaAlta({ emitterNif: nif, number: i.invoice.invoice_number, date, kind, taxTotal, total, previous: i.head.huella, generatedAt });
  const payload = {
    emitter: { nif, name: String(i.tenant.name).trim() },
    number: i.invoice.invoice_number, date, kind,
    subsanacion: i.fix ? { previous: i.fix.previous } : null,
    operation_date: i.invoice.operation_date ? fechaEs(`${i.invoice.operation_date}T12:00:00Z`) : null,
    description: description(i.invoice),
    recipient: snapshot.client ? (snapshot.client.id_type
      ? { name: snapshot.client.name, id: { country: snapshot.client.country, type: snapshot.client.id_type, number: snapshot.client.nif } }
      : { name: snapshot.client.name, nif: snapshot.client.nif }) : null,
    rectification: isRectification(kind) ? {
      type: i.invoice.rectification_type || 'I', reason: i.invoice.rectification_reason ?? null,
      invoices: i.original ? [{ emitter_nif: nif, number: i.original.invoice_number, date: fechaEs(i.original.issued_at ?? i.original.sent_at ?? i.original.created_at) }] : [],
    } : null,
    // Impuesto 01 (IVA), régimen 01 (general). Cada tramo: tipo, base, cuota y, si va sin IVA, el motivo.
    breakdown: totals.tax_breakdown.map(l => ({ tax: '01', regime: '01', rate: l.rate, base: amount(l.base), amount: amount(l.amount), reason: l.reason ?? null })),
    tax_total: taxTotal, total,
    chain: chainOf(i.head),
    system: sistemaDe(i.tenant.id),
    generated_at: generatedAt, huella,
  };
  return {
    record: { kind: 'alta', invoice_id: i.invoice.id, emitter_nif: nif, invoice_number: i.invoice.invoice_number, invoice_date: date, invoice_kind: kind, tax_total: taxTotal, total, prev_huella: i.head.huella ?? '', huella, generated_at: generatedAt, payload, env: i.env, subsanacion: !!i.fix },
    patch: { status: i.status, issued_at: i.now.toISOString(), operation_date: i.invoice.operation_date ?? null, invoice_kind: kind, tax_breakdown: totals.tax_breakdown, issue_snapshot: snapshot },
    totals,
  };
}

/** Registro de anulación de una factura emitida. */
export function buildAnulacion(i: { tenant: Row; invoice: Row; alta: Row; head: ChainHead; now: Date; env: 'test' | 'prod'; fix?: boolean }) {
  const generatedAt = fechaHoraHuso(i.now);
  const { emitter_nif, invoice_number, invoice_date } = i.alta;
  const huella = huellaAnulacion({ emitterNif: emitter_nif, number: invoice_number, date: invoice_date, previous: i.head.huella, generatedAt });
  const payload = { emitter: { nif: emitter_nif, name: String(i.tenant.name).trim() }, number: invoice_number, date: invoice_date, subsanacion: i.fix ? { previous: 'S' } : null, chain: chainOf(i.head), system: sistemaDe(i.tenant.id), generated_at: generatedAt, huella };
  return { record: { kind: 'anulacion', invoice_id: i.invoice.id, emitter_nif, invoice_number, invoice_date, invoice_kind: null, tax_total: null, total: null, prev_huella: i.head.huella ?? '', huella, generated_at: generatedAt, payload, env: i.env, subsanacion: !!i.fix }, patch: {} };
}

export async function chainHead(client: SupabaseClient, tenantId: string): Promise<ChainHead> {
  const { data, error } = await client.from('verifactu_records').select('seq,huella,emitter_nif,invoice_number,invoice_date')
    .eq('tenant_id', tenantId).order('seq', { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`No se ha podido leer la cadena de registros: ${error.message}`);
  return data ? { ...data, seq: Number(data.seq) } as ChainHead : { seq: 0, huella: null };
}

/**
 * Añade un registro al final de la cadena. La huella depende del registro anterior: si otro
 * registro entra a la vez, la base de datos lo rechaza y se vuelve a calcular con la cadena nueva.
 */
export async function appendRecord(client: SupabaseClient, tenantId: string, build: (head: ChainHead) => { record: Row; patch: Row }): Promise<Row> {
  for (let attempt = 1; ; attempt++) {
    const head = await chainHead(client, tenantId);
    const { record, patch } = build(head);
    const { data, error } = await client.rpc('verifactu_append', { p_tenant: tenantId, p_expected_seq: head.seq, p_record: record, p_invoice: patch });
    if (!error) return (Array.isArray(data) ? data[0] : data) as Row;
    if (/CHAIN_MOVED/.test(error.message) && attempt < 6) continue;
    throw new Error(error.message);
  }
}

/** Recalcula la huella de cada registro y comprueba que enlaza con el anterior. */
export function verifyChain(records: Row[]): { ok: boolean; count: number; broken_at: number | null; reason: string | null } {
  let prev: Row | null = null;
  for (const r of records.slice().sort((a, b) => Number(a.seq) - Number(b.seq))) {
    const bad = (reason: string) => ({ ok: false, count: records.length, broken_at: Number(r.seq), reason });
    if (Number(r.seq) !== (prev ? Number(prev.seq) + 1 : 1)) return bad('Falta un registro en la cadena.');
    if ((r.prev_huella ?? null) !== (prev?.huella ?? null)) return bad('No enlaza con el registro anterior.');
    const expected = r.kind === 'alta'
      ? huellaAlta({ emitterNif: r.emitter_nif, number: r.invoice_number, date: r.invoice_date, kind: r.invoice_kind, taxTotal: r.tax_total, total: r.total, previous: r.prev_huella ?? null, generatedAt: r.generated_at })
      : huellaAnulacion({ emitterNif: r.emitter_nif, number: r.invoice_number, date: r.invoice_date, previous: r.prev_huella ?? null, generatedAt: r.generated_at });
    if (expected !== r.huella) return bad('La huella no corresponde al contenido del registro.');
    prev = r;
  }
  return { ok: true, count: records.length, broken_at: null, reason: null };
}

/** Dirección del QR de una factura emitida. */
export function qrOf(env: 'test' | 'prod', record: Row): string {
  return qrUrl(env, { emitterNif: record.emitter_nif, number: record.invoice_number, date: record.invoice_date, total: record.total });
}
