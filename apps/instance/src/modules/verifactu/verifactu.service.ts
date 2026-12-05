import { Injectable, Inject, BadRequestException, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { SupabaseClient } from '@supabase/supabase-js';
import axios from 'axios';
import { Agent } from 'https';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { LicenseService } from '../license/license.service';
import { NotificationsService } from '../notifications/notifications.service';
import { isValidSpanishNif, normalizeNif, verifactuSettings } from './fiscal.util';
import { appendRecord, buildAlta, buildAnulacion, isRectification, issueProblems, kindOf, qrOf, verifyChain } from './registro';
import { SISTEMA } from './sistema';
import { MAX_PER_SEND, endpoint, parseResponse, requestXml, type SendResult } from './xml';
import { certInfo, loadCert, parseP12, removeCert, saveCert, type StoredCert } from './cert';

type Row = Record<string, any>;
/** Espera entre reintentos cuando el envío falla entero (sin conexión, servicio caído, certificado rechazado): 1, 2, 4… minutos, hasta 6 horas. */
const backoffMinutes = (tries: number) => Math.min(360, 2 ** Math.max(0, tries - 1));
/** A partir de cuántos intentos seguidos se avisa al dueño. */
const ALERT_AT_TRIES = 5;
const RECORD_LIST = 'id,seq,kind,invoice_id,invoice_number,invoice_date,invoice_kind,total,status,superseded,tries,next_at,sent_at,last_error,aeat_csv,env,created_at';

@Injectable()
export class VerifactuService {
  private readonly logger = new Logger(VerifactuService.name);
  private running = false;

  constructor(
    @Inject(SUPABASE_ADMIN) private client: SupabaseClient,
    private config: ConfigService,
    private notifications: NotificationsService,
  ) {}

  // Puntos que las pruebas sustituyen: el certificado guardado y la llamada al servicio.
  protected storedCert(): StoredCert | null { return loadCert(); }
  protected async post(url: string, xml: string, cert: StoredCert): Promise<{ status: number; body: string }> {
    const res = await axios.post(url, xml, {
      httpsAgent: new Agent({ key: cert.key, cert: cert.cert }),
      headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '""' },
      timeout: 60_000, responseType: 'text', transformResponse: x => x, validateStatus: () => true,
    });
    return { status: res.status, body: String(res.data ?? '') };
  }

  private async tenantOf(tenantId: string): Promise<Row> {
    const { data } = await this.client.from('tenants').select('*').eq('id', tenantId).single();
    if (!data) throw new NotFoundException('Empresa no encontrada');
    return data;
  }

  // ── Estado y ajustes ─────────────────────────────────────────

  /** Estado de Veri*factu en la instalación: ajustes, certificado, registros y comprobación de la cadena. */
  async status(tenantId: string) {
    const tenant = await this.tenantOf(tenantId);
    const records = await this.allRecords(tenantId);
    const live = records.filter(r => !r.superseded);
    const cert = certInfo(this.storedCert());
    const nif = normalizeNif(tenant.nif_cif);
    return {
      ...verifactuSettings(tenant),
      system: { name: SISTEMA.name, version: SISTEMA.version, producer: SISTEMA.producer.name },
      company: { name: tenant.name ?? '', nif, nif_valid: isValidSpanishNif(nif), country: tenant.country ?? 'ES' },
      certificate: cert,
      // El certificado puede ser de un representante: se avisa, no se impide.
      certificate_matches: cert?.nif ? cert.nif === nif : null,
      records: records.length,
      pending: live.filter(r => r.status === 'pending').length,
      rejected: live.filter(r => r.status === 'rejected').length,
      with_errors: live.filter(r => r.status === 'accepted_with_errors').length,
      chain: verifyChain(records),
    };
  }

  /**
   * Enciende o apaga Veri*factu y elige el entorno. Una vez hay registros no se apaga ni se cambia
   * de entorno: la cadena es una sola y lo emitido ya lleva su QR.
   */
  async configure(tenantId: string, dto: { enabled?: boolean; env?: string }) {
    const tenant = await this.tenantOf(tenantId);
    const current = verifactuSettings(tenant);
    const next = { enabled: dto.enabled ?? current.enabled, env: dto.env === 'prod' || dto.env === 'test' ? dto.env : current.env };
    const { data: any1 } = await this.client.from('verifactu_records').select('id').eq('tenant_id', tenantId).limit(1);
    const hasRecords = (any1 ?? []).length > 0;
    if (hasRecords && (next.enabled !== current.enabled || next.env !== current.env)) {
      throw new BadRequestException('Ya hay facturas registradas: Veri*factu no se puede apagar ni cambiar de entorno. Si estabas haciendo pruebas, pide a soporte que deje la instalación limpia antes de pasar a real.');
    }
    if (next.enabled) {
      if ((tenant.country ?? 'ES') !== 'ES') throw new BadRequestException('Veri*factu es para empresas establecidas en España.');
      if (!String(tenant.name ?? '').trim() || !isValidSpanishNif(tenant.nif_cif)) throw new BadRequestException('Antes de activar Veri*factu pon el nombre o razón social y un NIF válido en Configuración → Empresa.');
      if (next.env === 'prod' && !this.storedCert()) throw new BadRequestException('Para el entorno real hace falta subir antes el certificado.');
    }
    const value = { ...(tenant.verifactu ?? {}), enabled: next.enabled, env: next.env };
    const { error } = await this.client.from('tenants').update({ verifactu: value }).eq('id', tenantId);
    if (error) throw new BadRequestException(error.message);
    this.logger.log(`Veri*factu ${next.enabled ? 'activado' : 'apagado'} (${next.env})`);
    return this.status(tenantId);
  }

  // ── Certificado ──────────────────────────────────────────────

  async uploadCertificate(tenantId: string, dto: { file?: string; password?: string; seal?: boolean }) {
    const raw = String(dto.file ?? '').replace(/^data:[^,]*,/, '');
    if (!raw) throw new BadRequestException('Falta el fichero del certificado.');
    const buffer = Buffer.from(raw, 'base64');
    if (buffer.length < 100 || buffer.length > 200_000) throw new BadRequestException('El fichero no parece un certificado .p12 o .pfx.');
    const cert = parseP12(buffer, String(dto.password ?? ''), !!dto.seal);
    if (new Date(cert.valid_to).getTime() <= Date.now()) throw new BadRequestException(`Este certificado caducó el ${new Date(cert.valid_to).toLocaleDateString('es-ES')}.`);
    saveCert(cert);
    this.logger.log(`Certificado guardado: ${cert.subject}, válido hasta ${cert.valid_to.slice(0, 10)}`);
    return this.status(tenantId);
  }

  async deleteCertificate(tenantId: string) {
    const tenant = await this.tenantOf(tenantId);
    const vf = verifactuSettings(tenant);
    if (vf.enabled && vf.env === 'prod') throw new BadRequestException('Con Veri*factu activo en real no se puede quitar el certificado: sube el nuevo y sustituirá al actual.');
    removeCert();
    return this.status(tenantId);
  }

  // ── Registros ────────────────────────────────────────────────

  private async allRecords(tenantId: string): Promise<Row[]> {
    const out: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await this.client.from('verifactu_records')
        .select('seq,kind,emitter_nif,invoice_number,invoice_date,invoice_kind,tax_total,total,prev_huella,huella,generated_at,status,superseded')
        .eq('tenant_id', tenantId).order('seq', { ascending: true }).range(from, from + 999);
      if (error) throw new Error(error.message);
      out.push(...(data ?? []));
      if ((data ?? []).length < 1000) return out;
    }
  }

  async list(tenantId: string, q: { page?: string | number; status?: string }) {
    const page = Math.max(1, Number(q.page) || 1), size = 50;
    let query = this.client.from('verifactu_records').select(RECORD_LIST, { count: 'exact' }).eq('tenant_id', tenantId);
    if (q.status === 'attention') query = query.in('status', ['rejected', 'accepted_with_errors']).eq('superseded', false);
    else if (q.status) query = query.eq('status', q.status);
    const { data, count, error } = await query.order('seq', { ascending: false }).range((page - 1) * size, page * size - 1);
    if (error) throw new BadRequestException(error.message);
    return { data: data ?? [], total: count ?? 0, page, page_size: size };
  }

  async get(tenantId: string, id: string) {
    const { data } = await this.client.from('verifactu_records').select('*').eq('tenant_id', tenantId).eq('id', id).maybeSingle();
    if (!data) throw new NotFoundException('Registro no encontrado');
    return { ...data, qr_url: data.kind === 'alta' ? qrOf(data.env === 'prod' ? 'prod' : 'test', data) : null };
  }

  /**
   * Corrige un registro que la Agencia Tributaria rechazó o aceptó con errores: con los datos ya
   * arreglados (NIF del cliente, razón social…) se añade a la cadena un registro nuevo de
   * subsanación. No cambia el número, la fecha ni los importes: eso sería una rectificativa.
   */
  async resubmit(tenantId: string, id: string) {
    const record = await this.get(tenantId, id);
    if (record.superseded || !['rejected', 'accepted_with_errors'].includes(record.status)) throw new BadRequestException('Este registro no necesita corrección.');
    const tenant = await this.tenantOf(tenantId);
    const { data: invoice } = await this.client.from('invoices').select('*').eq('id', record.invoice_id).eq('tenant_id', tenantId).maybeSingle();
    if (!invoice) throw new NotFoundException('Factura no encontrada');
    const env = record.env === 'prod' ? 'prod' as const : 'test' as const;
    const now = new Date();
    try {
      if (record.kind === 'anulacion') {
        const { data: alta } = await this.client.from('verifactu_records').select('*').eq('tenant_id', tenantId).eq('invoice_id', invoice.id).eq('kind', 'alta').order('seq', { ascending: false }).limit(1).maybeSingle();
        return await appendRecord(this.client, tenantId, head => buildAnulacion({ tenant, invoice, alta: alta ?? record, head, now, env, fix: true }));
      }
      const { data: client } = await this.client.from('clients').select('*').eq('id', invoice.client_id).eq('tenant_id', tenantId).maybeSingle();
      const original = isRectification(kindOf(invoice)) && invoice.converted_from_id
        ? (await this.client.from('invoices').select('*').eq('id', invoice.converted_from_id).eq('tenant_id', tenantId).maybeSingle()).data : null;
      const problems = issueProblems(tenant, invoice, client ?? null);
      if (problems.length) throw new BadRequestException(`Todavía no se puede volver a enviar. ${problems.join(' ')}`);
      return await appendRecord(this.client, tenantId, head => buildAlta({
        tenant, invoice, client: client ?? null, original, head, now, env, status: invoice.status,
        fix: { previous: record.status === 'rejected' ? 'X' : 'N', date: record.invoice_date },
      }));
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      this.logger.error(`No se ha podido subsanar el registro ${record.seq}: ${err.message}`);
      throw new BadRequestException('No se ha podido crear el registro de corrección. Vuelve a intentarlo.');
    }
  }

  // ── Envío ────────────────────────────────────────────────────

  /** Cada minuto: envía lo pendiente respetando la espera que marca la Agencia Tributaria. */
  @Cron('35 * * * * *')
  async cron(): Promise<void> {
    if (LicenseService.blocked() || this.running) return;
    this.running = true;
    try {
      const { data: tenants, error } = await this.client.from('tenants').select('id, name, email, nif_cif, verifactu');
      if (error) return;   // la instalación aún no tiene la columna
      for (const t of (tenants ?? []) as Row[]) {
        if (verifactuSettings(t).enabled) await this.sendPending(t).catch(e => this.logger.error(`Envío Veri*factu: ${e.message}`));
      }
    } finally { this.running = false; }
  }

  /** Lanza un envío ahora (sigue respetando la espera entre envíos). */
  async sendNow(tenantId: string) {
    const outcome = await this.sendPending(await this.tenantOf(tenantId));
    return { ...outcome, status: await this.status(tenantId) };
  }

  /**
   * Un envío: los registros pendientes, en el orden de la cadena y como mucho mil. Devuelve qué pasó.
   * Si el envío falla entero se reintenta más tarde, cada vez con más espera; nada se pierde ni se salta.
   */
  async sendPending(tenant: Row, now = new Date()): Promise<{ sent: number; reason?: string }> {
    const cert = this.storedCert();
    if (!cert) return { sent: 0, reason: 'Falta el certificado.' };
    if (new Date(cert.valid_to).getTime() <= now.getTime()) return { sent: 0, reason: 'El certificado está caducado.' };
    const env = verifactuSettings(tenant).env;

    const { data: rows, error } = await this.client.from('verifactu_records').select('*')
      .eq('tenant_id', tenant.id).eq('status', 'pending').eq('env', env).order('seq', { ascending: true }).limit(MAX_PER_SEND);
    if (error) throw new Error(error.message);
    const pending = (rows ?? []) as Row[];
    if (!pending.length) return { sent: 0, reason: 'No hay nada pendiente.' };
    if (new Date(pending[0].next_at).getTime() > now.getTime()) return { sent: 0, reason: 'Esperando para reintentar.' };

    const { data: chain } = await this.client.from('verifactu_chain').select('wait_seconds,last_send_at').eq('tenant_id', tenant.id).maybeSingle();
    const waitMs = Number(chain?.wait_seconds ?? 60) * 1000;
    if (chain?.last_send_at && now.getTime() - new Date(chain.last_send_at).getTime() < waitMs && pending.length < MAX_PER_SEND) {
      return { sent: 0, reason: 'Esperando el tiempo entre envíos que marca la Agencia Tributaria.' };
    }

    // Un envío es de un solo obligado: si el NIF de la empresa cambió, los registros siguientes van en otro.
    const batch = pending.filter(r => r.emitter_nif === pending[0].emitter_nif);
    const xml = requestXml({ name: batch[0].payload?.emitter?.name ?? tenant.name, nif: batch[0].emitter_nif }, batch.map(r => ({ kind: r.kind, payload: r.payload })));

    let result: SendResult;
    try {
      const res = await this.post(endpoint(env, cert.seal), xml, cert);
      result = parseResponse(res.body);
      if (result.fault === 'Respuesta que no se entiende') result.fault = `El servicio respondió ${res.status} sin un mensaje legible.`;
    } catch (err: any) {
      result = { fault: `Sin conexión con la Agencia Tributaria: ${String(err?.message ?? err).slice(0, 200)}`, state: null, csv: null, waitSeconds: null, lines: [] };
    }
    const stamp = now.toISOString();
    await this.client.from('verifactu_chain').update({ last_send_at: stamp, ...(result.waitSeconds ? { wait_seconds: result.waitSeconds } : {}) }).eq('tenant_id', tenant.id);

    if (result.fault) {
      const tries = Number(batch[0].tries ?? 0) + 1;
      const next = new Date(now.getTime() + backoffMinutes(tries) * 60_000).toISOString();
      await this.client.from('verifactu_records').update({ tries, next_at: next, last_error: result.fault.slice(0, 1500) }).in('id', batch.map(r => r.id));
      this.logger.warn(`Envío Veri*factu rechazado entero (intento ${tries}): ${result.fault}`);
      if (tries === ALERT_AT_TRIES) await this.alert(tenant, 'Las facturas no están llegando a la Agencia Tributaria', `Llevamos ${tries} intentos de envío sin éxito. Último error:\n\n${result.fault}\n\nLos registros siguen guardados y se seguirán reintentando. Revisa el certificado en Configuración → Veri*factu.`);
      return { sent: 0, reason: result.fault };
    }

    let ok = 0; const rejected: string[] = [];
    for (const r of batch) {
      const line = result.lines.find(l => l.operation === r.kind && l.number === r.invoice_number);
      if (!line) {   // el servicio no ha dicho nada de este registro: se reintenta
        await this.client.from('verifactu_records').update({ tries: Number(r.tries ?? 0) + 1, last_error: 'Sin respuesta para este registro.' }).eq('id', r.id);
        continue;
      }
      // Registro que ya estaba presentado (la respuesta anterior se perdió): vale su estado de entonces.
      const state = line.state === 'rejected' && line.duplicate === 'Correcta' ? 'accepted' : line.state === 'rejected' && line.duplicate === 'AceptadaConErrores' ? 'accepted_with_errors' : line.state;
      const errorText = state === 'accepted' ? null : [line.code, line.message].filter(Boolean).join(': ').slice(0, 1500) || null;
      await this.client.from('verifactu_records').update({ status: state, tries: Number(r.tries ?? 0) + 1, sent_at: stamp, aeat_csv: result.csv, aeat_response: line, last_error: errorText }).eq('id', r.id);
      if (state === 'rejected') rejected.push(`${r.invoice_number}: ${errorText ?? 'rechazado'}`); else ok++;
    }
    this.logger.log(`Envío Veri*factu: ${ok} aceptados, ${rejected.length} rechazados de ${batch.length}`);
    if (rejected.length) await this.alert(tenant, 'La Agencia Tributaria ha rechazado facturas', `Estos registros han sido rechazados y hay que corregirlos:\n\n${rejected.slice(0, 20).join('\n')}\n\nEntra en Configuración → Veri*factu, corrige el dato que se indica y pulsa «Volver a enviar».`);
    return { sent: ok };
  }

  /** Cada mañana: avisa cuando al certificado le quedan 30, 15, 7, 3 o 1 días, o ya ha caducado. */
  @Cron('0 0 9 * * *', { timeZone: 'Europe/Madrid' })
  async certificateReminder(): Promise<void> {
    if (LicenseService.blocked()) return;
    const info = certInfo(this.storedCert());
    if (!info || ![30, 15, 7, 3, 1, 0, -1].includes(info.days_left)) return;
    const { data: tenants } = await this.client.from('tenants').select('id, name, email, verifactu');
    for (const t of (tenants ?? []) as Row[]) {
      if (!verifactuSettings(t).enabled) continue;
      const when = new Date(info.valid_to).toLocaleDateString('es-ES');
      await this.alert(t, info.days_left <= 0 ? 'El certificado de Veri*factu ha caducado' : `El certificado de Veri*factu caduca en ${info.days_left} días`,
        `El certificado «${info.subject}» ${info.days_left <= 0 ? 'caducó' : 'caduca'} el ${when}. Sin un certificado en vigor las facturas no se pueden enviar a la Agencia Tributaria.\n\nRenuévalo y súbelo en Configuración → Veri*factu.`);
    }
  }

  private async alert(tenant: Row, subject: string, text: string): Promise<void> {
    const to = this.config.get<string>('LEAD_NOTIFY_EMAIL') || tenant.email;
    if (!to) return;
    await this.notifications.sendReplyEmail({ to, subject, text }).catch(e => this.logger.warn(`Aviso no enviado: ${e.message}`));
  }
}
