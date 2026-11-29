import { Injectable, Inject, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { SupabaseClient } from '@supabase/supabase-js';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';

interface ImapConfig { host: string; port: number; user: string; pass: string; }

/**
 * Correo entrante: lee el buzón del negocio por IMAP y guarda en la ficha de cada cliente los correos
 * que ha escrito él (y los que se le han enviado desde ese buzón). Solo se leen los correos cuya
 * dirección coincide con la de un cliente; el resto del buzón no se toca ni se guarda.
 * El buzón se abre en modo de solo lectura: no marca nada como leído ni mueve o borra mensajes.
 */
@Injectable()
export class EmailInboxService {
  private readonly logger = new Logger(EmailInboxService.name);
  private running = false;
  private tableReady: boolean | null = null;
  private last: { at: string; ok: boolean; saved: number; error?: string } | null = null;

  constructor(private readonly config: ConfigService, @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient) {}

  private env(k: string): string { return process.env[k] || this.config.get<string>(k) || ''; }

  /** Datos del buzón. Si no se han puesto aparte, se usan los del correo saliente (mismo usuario y contraseña). */
  getConfig(): ImapConfig & { own: boolean } {
    const smtpHost = this.env('SMTP_HOST');
    const host = this.env('IMAP_HOST') || (smtpHost ? smtpHost.replace(/^smtp\./i, 'imap.') : '');
    return {
      host, port: Number(this.env('IMAP_PORT')) || 993,
      user: this.env('IMAP_USER') || this.env('SMTP_USER'), pass: this.env('IMAP_PASS') || this.env('SMTP_PASS'),
      own: !!this.env('IMAP_HOST') || !!this.env('IMAP_USER'),
    };
  }

  private async hasTable(): Promise<boolean> {
    if (this.tableReady) return true;
    const { error } = await this.sb.from('client_emails').select('id').limit(1);
    this.tableReady = !error;
    return this.tableReady;
  }

  private client(c: ImapConfig): ImapFlow {
    return new ImapFlow({ host: c.host, port: c.port, secure: c.port === 993, auth: { user: c.user, pass: c.pass }, logger: false, socketTimeout: 60000 });
  }

  async status() {
    const c = this.getConfig();
    const { count } = (await this.hasTable()) ? await this.sb.from('client_emails').select('id', { count: 'exact', head: true }) : { count: 0 };
    return {
      configured: !!(c.host && c.user && c.pass), host: c.host, port: c.port, user: c.user, uses_smtp_account: !c.own,
      table_ready: await this.hasTable(), enabled: this.env('IMAP_SYNC') !== 'off', saved: count ?? 0, last_sync: this.last,
    };
  }

  /** Prueba de conexión: entra al buzón y cuenta los mensajes, sin leer ninguno. */
  async test(over?: Partial<ImapConfig>) {
    const base = this.getConfig();
    const c: ImapConfig = { host: over?.host || base.host, port: Number(over?.port) || base.port, user: over?.user || base.user, pass: over?.pass || base.pass };
    if (!c.host || !c.user || !c.pass) return { ok: false, error: 'Faltan el servidor, el usuario o la contraseña del buzón.' };
    const imap = this.client(c);
    try {
      await imap.connect();
      const st: any = await imap.status('INBOX', { messages: true });
      await imap.logout();
      return { ok: true, message: `Conexión correcta con ${c.user}: ${st?.messages ?? 0} mensajes en la bandeja de entrada.` };
    } catch (e: any) {
      try { await imap.logout(); } catch { /* ya cerrado */ }
      return { ok: false, error: e?.responseText || e?.message || 'No se ha podido conectar' };
    }
  }

  @Cron('0 */10 * * * *')
  async cron() {
    if (this.env('IMAP_SYNC') === 'off') return;
    await this.sync().catch((e: any) => this.logger.warn(`sync: ${e.message}`));
  }

  /** Trae al programa los correos de los clientes. Devuelve cuántos se han guardado nuevos. */
  async sync(onlyClientId?: string): Promise<{ ok: boolean; saved: number; checked: number; error?: string }> {
    if (this.running) return { ok: true, saved: 0, checked: 0 };
    const c = this.getConfig();
    if (!c.host || !c.user || !c.pass) return { ok: false, saved: 0, checked: 0, error: 'El buzón no está configurado.' };
    if (!(await this.hasTable())) return { ok: false, saved: 0, checked: 0, error: 'Falta ejecutar en Supabase la migración 031_client_emails.sql.' };
    this.running = true;
    let saved = 0, checked = 0;
    const imap = this.client(c);
    try {
      let q = this.sb.from('clients').select('id, tenant_id, email, contact_email, billing_email');
      if (onlyClientId) q = q.eq('id', onlyClientId);
      const { data: clients } = await q;
      // Dirección → clientes que la tienen (el propio buzón no cuenta: sería todo el correo).
      const own = c.user.toLowerCase();
      const byAddr = new Map<string, { id: string; tenant_id: string }[]>();
      for (const cl of (clients ?? []) as any[]) {
        for (const a of [cl.email, cl.contact_email, cl.billing_email]) {
          const addr = String(a ?? '').trim().toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr) || addr === own) continue;
          const list = byAddr.get(addr) ?? [];
          if (!list.some(x => x.id === cl.id)) list.push({ id: cl.id, tenant_id: cl.tenant_id });
          byAddr.set(addr, list);
        }
      }
      if (!byAddr.size) { this.last = { at: new Date().toISOString(), ok: true, saved: 0 }; return { ok: true, saved: 0, checked: 0 }; }

      // La primera vez (o al pedirlo para un cliente) se miran 6 meses; después basta con la última semana.
      const { count } = await this.sb.from('client_emails').select('id', { count: 'exact', head: true });
      const since = new Date(Date.now() - (onlyClientId || !count ? 180 : 7) * 86400000);

      await imap.connect();
      const boxes = await imap.list();
      const sent = boxes.find(b => b.specialUse === '\\Sent')?.path;
      for (const [folder, direction] of [['INBOX', 'in'], ...(sent ? [[sent, 'out']] : [])] as [string, 'in' | 'out'][]) {
        const lock = await imap.getMailboxLock(folder, { readOnly: true });
        try {
          for (const [addr, owners] of byAddr) {
            const uids = (await imap.search(direction === 'in' ? { since, from: addr } : { since, to: addr }, { uid: true })) || [];
            for (const uid of uids.slice(-60)) {
              checked++;
              const msg: any = await imap.fetchOne(String(uid), { envelope: true, source: { maxLength: 400000 } } as any, { uid: true });
              if (!msg?.envelope) continue;
              const messageId = String(msg.envelope.messageId || `${folder}:${uid}`).slice(0, 300);
              const { data: have } = await this.sb.from('client_emails').select('client_id').eq('message_id', messageId).in('client_id', owners.map(o => o.id));
              const missing = owners.filter(o => !((have ?? []) as any[]).some(h => h.client_id === o.id));
              if (!missing.length) continue;
              let text = ''; let attachments: { name: string; size: number }[] = [];
              try {
                const parsed = await simpleParser(msg.source);
                text = String(parsed.text || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
                attachments = (parsed.attachments ?? []).filter(a => a.filename).map(a => ({ name: String(a.filename).slice(0, 200), size: a.size ?? 0 })).slice(0, 20);
              } catch (e: any) { this.logger.warn(`correo ${messageId} ilegible: ${e.message}`); }
              const one = (l: any[]) => (l ?? []).map(x => x.address).filter(Boolean).join(', ').slice(0, 500);
              const row = {
                message_id: messageId, direction,
                from_addr: one(msg.envelope.from), to_addr: one(msg.envelope.to),
                subject: String(msg.envelope.subject ?? '(sin asunto)').slice(0, 500),
                snippet: text.replace(/\s+/g, ' ').slice(0, 240), body: text.slice(0, 30000),
                attachments, sent_at: new Date(msg.envelope.date ?? Date.now()).toISOString(),
              };
              const { error } = await this.sb.from('client_emails').insert(missing.map(o => ({ ...row, tenant_id: o.tenant_id, client_id: o.id })));
              if (error) this.logger.warn(`no se guardó el correo ${messageId}: ${error.message}`); else saved += missing.length;
            }
          }
        } finally { lock.release(); }
      }
      await imap.logout();
      this.last = { at: new Date().toISOString(), ok: true, saved };
      if (saved) this.logger.log(`Correos de clientes guardados: ${saved}`);
      return { ok: true, saved, checked };
    } catch (e: any) {
      try { await imap.logout(); } catch { /* ya cerrado */ }
      const error = e?.responseText || e?.message || 'error';
      this.last = { at: new Date().toISOString(), ok: false, saved, error };
      return { ok: false, saved, checked, error };
    } finally { this.running = false; }
  }

  async forClient(tenantId: string, clientId: string) {
    if (!(await this.hasTable())) return { ready: false, emails: [] as any[] };
    const { data, error } = await this.sb.from('client_emails')
      .select('id, direction, from_addr, to_addr, subject, snippet, body, attachments, sent_at')
      .eq('tenant_id', tenantId).eq('client_id', clientId).order('sent_at', { ascending: false }).limit(100);
    if (error) throw new BadRequestException(error.message);
    return { ready: true, emails: data ?? [] };
  }
}
