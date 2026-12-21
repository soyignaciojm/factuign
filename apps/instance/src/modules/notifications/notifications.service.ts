import { Injectable, Logger } from '@nestjs/common';
import { esc } from '../../common/html.util';
import { createClient } from '@supabase/supabase-js';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
type Attachment = { filename: string; content: Buffer; contentType: string };
import axios from 'axios';
import { meetingSteps, shortMeetingDate } from '../reports/meeting-report';

/** Firma con la foto de perfil (la misma de las páginas /wa/, servida en público) para los correos a clientes. */
function photoSignature(companyName: string): string {
  const base = (process.env.APP_URL ?? '').replace(/\/$/, '');
  const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const photo = base ? `<td style="padding-right:12px;vertical-align:middle"><img src="${base}/wa/foto.jpg" width="52" height="52" alt="Ignacio Jiménez" style="display:block;width:52px;height:52px;border-radius:50%;object-fit:cover"></td>` : '';
  return `<table cellpadding="0" cellspacing="0" style="margin-top:4px"><tr>${photo}<td style="vertical-align:middle">
    <p style="margin:0;color:#111827;font-size:14px;font-weight:600">Ignacio Jiménez</p>
    <p style="margin:2px 0 0;color:#6b7280;font-size:13px">Consultor IA &amp; Desarrollo IA</p>
    ${companyName ? `<p style="margin:2px 0 0;color:#9ca3af;font-size:13px">${esc(companyName)}</p>` : ''}
  </td></tr></table>`;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private transporter: nodemailer.Transporter | null = null;

  constructor(private config: ConfigService) {
    this.initTransporter();
  }

  private initTransporter() {
    const host = process.env.SMTP_HOST || this.config.get<string>('SMTP_HOST');
    const user = process.env.SMTP_USER || this.config.get<string>('SMTP_USER');
    const pass = process.env.SMTP_PASS || this.config.get<string>('SMTP_PASS');
    if (!host || !user || !pass) return;
    const port = +(process.env.SMTP_PORT || this.config.get<string>('SMTP_PORT') || '587');
    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
      tls: { rejectUnauthorized: false },
    });
    // Punto único por el que sale TODO el correo: aquí se le pone la foto y el color de la marca,
    // así ninguna plantilla (ni las que llaman a sendMail directamente) puede salir sin ellos.
    const raw = this.transporter.sendMail.bind(this.transporter);
    (this.transporter as any).sendMail = async (mail: any) => raw(await this.brand(mail));
    this.logger.log(`SMTP transporter inicializado: ${host}:${port} (secure=${port === 465})`);
  }

  private brandColor: { value: string; at: number } | null = null;
  /** Color principal de la empresa (Ajustes). Se consulta como mucho cada 10 minutos. */
  private async getBrandColor(): Promise<string | null> {
    if (this.brandColor && Date.now() - this.brandColor.at < 10 * 60000) return this.brandColor.value || null;
    try {
      const url = process.env.SUPABASE_URL || this.config.get<string>('SUPABASE_URL');
      const key = process.env.SUPABASE_SERVICE_KEY || this.config.get<string>('SUPABASE_SERVICE_KEY');
      if (!url || !key) return null;
      const { data } = await createClient(url, key).from('tenants').select('primary_color').limit(1).single();
      const value = /^#[0-9a-f]{6}$/i.test(String((data as any)?.primary_color ?? '')) ? String((data as any).primary_color) : '';
      this.brandColor = { value, at: Date.now() };
      return value || null;
    } catch { return null; }
  }

  /** Marca de la casa en cada correo: mismo color en todos y la foto en la firma, incrustada en el propio mensaje. */
  private async brand(mail: any): Promise<any> {
    let html: string = typeof mail?.html === 'string' ? mail.html : '';
    if (!html) return mail;
    // 1) Un solo color: el de la empresa sustituye al color por defecto de las plantillas.
    const color = await this.getBrandColor();
    if (color) html = html.replace(/#6366f1/gi, color);
    // 2) Firma con foto si la plantilla no la trae, colocada donde va la firma (no como bloque suelto al final).
    if (!html.includes('/wa/foto.jpg')) {
      const textSignature = /<p[^>]*>\s*Un saludo,\s*<br\s*\/?>\s*<strong[^>]*>([^<]*)<\/strong>\s*<\/p>/i;
      const lastCell = /<\/td>\s*<\/tr>\s*<\/table>\s*<\/body>/i;
      const rule = '<hr style="border:none;border-top:1px solid #e5e7eb;margin:22px 0 12px">';
      if (textSignature.test(html)) {
        // Plantillas con «Un saludo, Empresa»: la firma de texto se cambia por la firma con foto.
        html = html.replace(textSignature, (_m: string, company: string) => photoSignature(company.trim()));
      } else if (lastCell.test(html)) {
        // Plantillas de una sola tarjeta: la firma va dentro de la tarjeta, al final del texto.
        html = html.replace(lastCell, (m: string) => `${rule}${photoSignature('')}${m}`);
      } else if (/<\/body>/i.test(html)) {
        html = html.replace(/<\/body>/i, `<div style="max-width:600px;margin:0 auto;padding:0 28px 24px">${rule}${photoSignature('')}</div></body>`);
      }
    }
    // La foto va como imagen enlazada (/wa/foto.jpg), igual que en el correo de acceso al curso.
    // No se incrusta como adjunto: el usuario lo probó y entonces aparece como archivo adjunto en el buzón.
    return { ...mail, html };
  }

  private getTransporter(): nodemailer.Transporter | null {
    if (!this.transporter) this.initTransporter();
    return this.transporter;
  }

  async sendInvoiceEmail(opts: {
    to: string;
    clientName: string;
    invoiceNumber: string;
    total: number;
    currency: string;
    pdfUrl?: string;
    portalLink?: string;
    paymentLink?: string;
    type: 'invoice' | 'quote';
    companyName: string;
    primaryColor?: string;
  }) {
    if (!this.getTransporter()) {
      this.logger.warn('SMTP no configurado — email no enviado');
      return;
    }

    const label  = opts.type === 'invoice' ? 'factura' : 'presupuesto';
    const Label  = label.charAt(0).toUpperCase() + label.slice(1);
    const amount = new Intl.NumberFormat('es-ES', { style: 'currency', currency: opts.currency }).format(opts.total);
    const color  = opts.primaryColor ?? '#6366f1';

    // Descargar PDF para adjuntarlo si hay URL
    const attachments: Attachment[] = [];
    if (opts.pdfUrl) {
      try {
        const res = await axios.get(opts.pdfUrl, { responseType: 'arraybuffer', timeout: 15000 });
        attachments.push({
          filename: `${opts.invoiceNumber}.pdf`,
          content:  Buffer.from(res.data),
          contentType: 'application/pdf',
        });
      } catch (e: any) {
        this.logger.warn(`No se pudo adjuntar PDF: ${e.message}`);
      }
    }

    const payBtn = opts.portalLink
      ? `<a href="${opts.portalLink}" style="display:inline-block;background:${color};color:#ffffff;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;margin-top:8px">Ver y pagar factura →</a>`
      : '';

    const html = `
<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 16px">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">

        <!-- Cabecera -->
        <tr><td style="background:${color};border-radius:12px 12px 0 0;padding:28px 36px">
          <p style="margin:0;color:rgba(255,255,255,0.85);font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:0.06em">${esc(opts.companyName)}</p>
          <h1 style="margin:6px 0 0;color:#ffffff;font-size:22px;font-weight:700">${Label} ${esc(opts.invoiceNumber)}</h1>
        </td></tr>

        <!-- Cuerpo -->
        <tr><td style="background:#ffffff;padding:36px;border-radius:0 0 12px 12px">
          <p style="margin:0 0 16px;color:#374151;font-size:15px">Hola <strong>${esc(opts.clientName)}</strong>,</p>
          <p style="margin:0 0 24px;color:#374151;font-size:15px;line-height:1.6">
            Te adjuntamos tu <strong>${label} ${esc(opts.invoiceNumber)}</strong> por un importe de
            <strong style="color:${color}">${amount}</strong>.
            ${opts.pdfUrl ? 'Encontrarás el PDF adjunto a este correo.' : ''}
          </p>

          ${payBtn ? `
          <table cellpadding="0" cellspacing="0" style="margin:0 0 28px">
            <tr><td style="border-radius:8px">${payBtn}</td></tr>
          </table>
          <p style="margin:0 0 24px;color:#6b7280;font-size:13px">
            Desde el portal puedes ver la factura, descargarla en PDF e realizar el pago con tarjeta de forma segura.
          </p>
          ` : ''}

          <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0">
          <p style="margin:0;color:#9ca3af;font-size:13px">
            Un saludo,<br>
            <strong style="color:#374151">${esc(opts.companyName)}</strong>
          </p>
        </td></tr>

        <!-- Footer -->
        <tr><td style="padding:20px 0;text-align:center">
          <p style="margin:0;color:#9ca3af;font-size:12px">Este correo ha sido enviado automáticamente. Por favor no respondas a este mensaje.</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

    await this.send(
      opts.to,
      `${Label} ${opts.invoiceNumber} — ${opts.companyName}`,
      html,
      attachments,
    );
    this.logger.log(`Invoice email → ${opts.to} (${opts.invoiceNumber})`);
  }

  async sendQuoteEmail(opts: {
    to: string;
    clientName: string;
    quoteNumber: string;
    total: number;
    currency: string;
    pdfUrl?: string;
    portalLink?: string;
    companyName: string;
    primaryColor?: string;
  }) {
    if (!this.getTransporter()) {
      this.logger.warn('SMTP no configurado — email de presupuesto no enviado');
      return;
    }

    const amount = new Intl.NumberFormat('es-ES', { style: 'currency', currency: opts.currency }).format(opts.total);
    const color  = opts.primaryColor ?? '#6366f1';

    const payBtn = opts.portalLink
      ? `<a href="${opts.portalLink}" style="display:inline-block;background:${color};color:#ffffff;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;margin-top:8px">Ver y aceptar presupuesto →</a>`
      : '';

    const html = `
<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 16px">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">
        <tr><td style="background:${color};border-radius:12px 12px 0 0;padding:28px 36px">
          <p style="margin:0;color:rgba(255,255,255,0.85);font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:0.06em">${esc(opts.companyName)}</p>
          <h1 style="margin:6px 0 0;color:#ffffff;font-size:22px;font-weight:700">Presupuesto ${esc(opts.quoteNumber)}</h1>
        </td></tr>
        <tr><td style="background:#ffffff;padding:36px;border-radius:0 0 12px 12px">
          <p style="margin:0 0 16px;color:#374151;font-size:15px">Hola <strong>${esc(opts.clientName)}</strong>,</p>
          <p style="margin:0 0 24px;color:#374151;font-size:15px;line-height:1.6">
            Te enviamos el presupuesto <strong>${esc(opts.quoteNumber)}</strong> por un importe de
            <strong style="color:${color}">${amount}</strong>.
            ${opts.pdfUrl ? 'Encontrarás el documento PDF adjunto a este correo.' : ''}
          </p>
          <p style="margin:0 0 20px;color:#374151;font-size:15px;line-height:1.6">
            Puedes revisarlo en detalle y <strong>aceptarlo digitalmente</strong> desde el siguiente botón.
            Tu aceptación quedará registrada con fecha, hora y firma electrónica.
          </p>
          ${payBtn ? `
          <table cellpadding="0" cellspacing="0" style="margin:0 0 28px">
            <tr><td style="border-radius:8px">${payBtn}</td></tr>
          </table>` : ''}
          <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0">
          <p style="margin:0;color:#9ca3af;font-size:13px">Un saludo,<br><strong style="color:#374151">${esc(opts.companyName)}</strong></p>
        </td></tr>
        <tr><td style="padding:20px 0;text-align:center">
          <p style="margin:0;color:#9ca3af;font-size:12px">Este correo ha sido enviado automáticamente. Por favor no respondas a este mensaje.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

    const attachments: Attachment[] = [];
    if (opts.pdfUrl) {
      try {
        const res = await axios.get(opts.pdfUrl, { responseType: 'arraybuffer', timeout: 15000 });
        attachments.push({
          filename: `${opts.quoteNumber}.pdf`,
          content:  Buffer.from(res.data),
          contentType: 'application/pdf',
        });
      } catch (e: any) {
        this.logger.warn(`No se pudo adjuntar PDF del presupuesto: ${e.message}`);
      }
    }

    await this.send(opts.to, `Presupuesto ${opts.quoteNumber} — ${opts.companyName}`, html, attachments);
    this.logger.log(`Quote email → ${opts.to} (${opts.quoteNumber})`);
  }

  async sendQuoteAcceptedEmail(opts: {
    to: string;
    quoteNumber: string;
    clientName: string;
    acceptedAt: string;
    acceptedIp: string;
    companyName: string;
    primaryColor?: string;
  }) {
    if (!this.getTransporter()) return;
    const color = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(opts.primaryColor ?? '')) ? String(opts.primaryColor) : '#6366f1';
    const fecha = new Date(opts.acceptedAt).toLocaleString('es-ES', { dateStyle: 'full', timeStyle: 'medium' });

    const html = `
<!DOCTYPE html><html lang="es">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 16px">
<tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">
  <tr><td style="background:${color};border-radius:12px 12px 0 0;padding:28px 36px">
    <p style="margin:0;color:rgba(255,255,255,0.85);font-size:13px;font-weight:600;text-transform:uppercase">Firma digital recibida</p>
    <h1 style="margin:6px 0 0;color:#fff;font-size:22px;font-weight:700">✓ Presupuesto aceptado</h1>
  </td></tr>
  <tr><td style="background:#fff;padding:36px;border-radius:0 0 12px 12px">
    <p style="margin:0 0 20px;color:#374151;font-size:15px">
      El cliente <strong>${esc(opts.clientName)}</strong> ha aceptado el presupuesto
      <strong>${esc(opts.quoteNumber)}</strong> mediante firma digital.
    </p>
    <div style="background:#f9fafb;border-radius:10px;padding:20px;border:1px solid #e5e7eb;margin-bottom:20px">
      <p style="margin:0 0 8px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#9ca3af">Datos de la firma</p>
      <table style="width:100%;font-size:14px">
        <tr><td style="color:#6b7280;padding:4px 0;width:140px">Aceptado por:</td><td style="font-weight:600;color:#111827">${esc(opts.clientName)}</td></tr>
        <tr><td style="color:#6b7280;padding:4px 0">Presupuesto:</td><td style="font-family:monospace;color:#374151">${esc(opts.quoteNumber)}</td></tr>
        <tr><td style="color:#6b7280;padding:4px 0">Fecha y hora:</td><td style="color:#374151">${fecha}</td></tr>
        <tr><td style="color:#6b7280;padding:4px 0">IP registrada:</td><td style="font-family:monospace;color:#374151">${esc(opts.acceptedIp)}</td></tr>
      </table>
    </div>
    <p style="margin:0 0 4px;color:#374151;font-size:14px">Puedes convertirlo en factura desde el panel de Presupuestos.</p>
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0">
    <p style="margin:0;color:#9ca3af;font-size:13px">${esc(opts.companyName)}</p>
  </td></tr>
</table>
</td></tr>
</table>
</body></html>`;

    await this.send(opts.to, `✓ ${esc(opts.quoteNumber)} aceptado por ${esc(opts.clientName)}`, html);
    this.logger.log(`Quote accepted email → ${opts.to} (${esc(opts.quoteNumber)})`);
  }

  /**
   * Correo a la persona que reserva: confirmación, día antes y el mismo día, las horas antes que tenga puestas el negocio.
   * Cita en línea → botón con el enlace de la videollamada; cita presencial → la dirección.
   */
  async sendCallEmail(opts: { to: string; kind: 'confirm' | 'day_before' | 'hour_before'; name: string; when: string; meetLink: string; subject: string; companyName: string; primaryColor?: string; mode?: 'online' | 'in_person'; address?: string; hours?: number }): Promise<boolean> {
    const transporter = this.getTransporter();
    if (!transporter) { this.logger.warn(`SMTP no disponible — correo de cita no enviado a ${opts.to}`); return false; }
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = opts.primaryColor ?? '#6366f1';
    const inPerson = opts.mode === 'in_person';
    const what = inPerson ? 'cita' : 'videollamada';
    const h = Number.isFinite(opts.hours) && (opts.hours as number) >= 1 ? Math.round(opts.hours as number) : 1;
    const inHours = h === 1 ? 'una hora' : `${h} horas`;
    const head = {
      confirm: inPerson ? 'Cita confirmada' : 'Videollamada confirmada',
      day_before: `Mañana tenemos la ${what}`,
      hour_before: `La ${what} empieza en ${inHours}`,
    }[opts.kind];
    const intro = {
      confirm: `Queda confirmada nuestra ${what} para el <strong>${esc(opts.when)}</strong> (hora de Madrid).`,
      day_before: `Te recuerdo que tenemos la ${what} el <strong>${esc(opts.when)}</strong> (hora de Madrid).`,
      hour_before: `En ${inHours} empezamos: <strong>${esc(opts.when)}</strong> (hora de Madrid).`,
    }[opts.kind];
    const where = inPerson
      ? (opts.address ? `<p style="margin:0 0 18px;padding:12px 16px;background:#f9fafb;border-left:3px solid ${color};border-radius:6px"><strong>Dirección:</strong> ${esc(opts.address)}</p>` : '')
      : (opts.meetLink ? `<p style="margin:0 0 8px"><a href="${esc(opts.meetLink)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:8px">Entrar a la videollamada</a></p>
  <p style="margin:0 0 18px;color:#6b7280;font-size:13px">O copia este enlace: ${esc(opts.meetLink)}</p>` : '<p style="margin:0 0 18px">Te enviaremos el enlace para conectarte antes de la reunión.</p>');
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td style="background:${color};border-radius:12px 12px 0 0;padding:24px 28px">
  <h1 style="margin:0;color:#fff;font-size:20px">${head}</h1>
</td></tr><tr><td style="background:#fff;padding:24px 28px;border-radius:0 0 12px 12px;color:#374151;font-size:15px;line-height:1.55">
  <p style="margin:0 0 12px">Hola${opts.name ? ` ${esc(opts.name)}` : ''},</p>
  <p style="margin:0 0 18px">${intro}${opts.subject ? ` Hablaremos de: ${esc(opts.subject)}.` : ''}</p>
  ${where}
  <p style="margin:0;color:#6b7280;font-size:13px">Si necesitas cambiar la hora, responde a este correo o escríbeme por WhatsApp.</p>
  <hr style="border:none;border-top:1px solid #e5e7eb;margin:22px 0 12px">
  ${photoSignature(opts.companyName)}
</td></tr></table></body></html>`;
    const from = process.env.SMTP_FROM || this.config.get('SMTP_FROM') || process.env.SMTP_USER || this.config.get('SMTP_USER', '');
    const address = String(from).match(/<([^>]+)>/)?.[1] ?? String(from);
    try {
      await transporter.sendMail({ from: { name: 'Ignacio Jiménez', address }, to: opts.to, subject: `${head} · ${opts.when}`, html });
      this.logger.log(`Call email (${opts.kind}) → ${opts.to}`);
      return true;
    } catch (err: any) {
      this.logger.error(`Call email to ${opts.to}: ${err.message}`);
      return false;
    }
  }

  /** Aviso al dueño del negocio (aparte del correo que recibe quien reserva): cita nueva o cita que alguien quiere cambiar. */
  async sendOwnerAppointmentEmail(opts: { to: string; kind: 'new' | 'change'; who: string; phone: string; when: string; mode: 'online' | 'in_person'; where: string; subject: string; inboxUrl: string }): Promise<boolean> {
    if (!this.getTransporter()) { this.logger.warn('Correo saliente sin configurar: aviso de cita no enviado'); return false; }
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = (await this.getBrandColor()) ?? '#6366f1';
    const row = (k: string, v: string) => v ? `<tr><td style="padding:4px 14px 4px 0;color:#6b7280;white-space:nowrap;vertical-align:top">${k}</td><td style="padding:4px 0;color:#111827">${v}</td></tr>` : '';
    const title = opts.kind === 'new' ? `Cita nueva: ${esc(opts.who)}` : `${esc(opts.who)} quiere cambiar su cita`;
    const intro = opts.kind === 'new'
      ? 'Se ha confirmado una cita por WhatsApp. Ya está en tu Google Calendar.'
      : 'Ha pulsado «Cambiar cita». La hora ha quedado libre en tu Google Calendar y se le han ofrecido otros huecos; si elige uno, recibirás el aviso de la cita nueva.';
    const body = `<p style="margin:0 0 14px">${intro}</p>
  <table cellpadding="0" cellspacing="0" style="font-size:14px">
    ${row(opts.kind === 'new' ? 'Cuándo' : 'Cita que deja', `<strong>${esc(opts.when)}</strong>`)}
    ${row('Tipo', opts.mode === 'in_person' ? 'Presencial' : 'En línea')}
    ${row(opts.mode === 'in_person' ? 'Dirección' : 'Enlace', opts.kind === 'new' ? esc(opts.where) : '')}
    ${row('Motivo', esc(opts.subject))}
    ${row('Teléfono', esc(opts.phone))}
  </table>`;
    const html = this.agentNotice(color, 'Agenda', title, body, esc(opts.inboxUrl));
    await this.send(opts.to, opts.kind === 'new' ? `Cita nueva: ${opts.who} · ${opts.when}` : `Cambio de cita: ${opts.who} · ${opts.when}`, html);
    return true;
  }

  /** Aviso al negocio: alguien necesita que le responda una persona por WhatsApp. */
  async sendHandoffEmail(opts: { to: string; primaryColor?: string; companyName: string; who: string; phone: string; message: string; inboxUrl: string; meeting?: { title: string; date: string; asked: boolean; url: string } }) {
    if (!this.getTransporter()) return;
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = opts.primaryColor ?? '#6366f1';
    const m = opts.meeting;
    const asked = !!m?.asked;
    const heading = asked ? `${esc(opts.who)} pregunta por lo tratado en la reunión` : `Tengo dudas con lo que plantea ${esc(opts.who)}`;
    const intro = asked
      ? 'Este cliente ha escrito por WhatsApp preguntando por algo de la reunión que va más allá de lo que figura en el informe. El agente no le ha contestado sobre eso: le ha dicho que te pasa nota y que te pondrás en contacto con él. Esto es lo que ha escrito:'
      : 'El agente no tiene claro qué hacer con lo que propone este contacto (no encaja en lo que sabe responder ni en los casos en los que puede dar cita). Le ha dicho que pasa nota al departamento y que os pondréis en contacto con él. Esto es lo que ha escrito:';
    const meetingBox = m ? `<p style="margin:0 0 18px;padding:12px 16px;background:#f9fafb;border-radius:8px">${asked ? 'Reunión' : 'Última reunión con este cliente'}: <strong>${esc(m.title)}</strong>${m.date ? ` (${esc(m.date)})` : ''}. <a href="${esc(m.url)}" style="color:${color};font-weight:600">Abrir el informe</a></p>` : '';
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td style="background:${color};border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:12px;font-weight:700;text-transform:uppercase">WhatsApp</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:20px">${heading}</h1>
</td></tr><tr><td style="background:#fff;padding:24px 28px;border-radius:0 0 12px 12px;color:#374151;font-size:14px;line-height:1.55">
  <p style="margin:0 0 12px">${intro}</p>
  <blockquote style="margin:0 0 18px;padding:12px 16px;background:#f9fafb;border-left:3px solid ${color};border-radius:6px;white-space:pre-wrap">${esc(opts.message)}</blockquote>
  ${meetingBox}<p style="margin:0 0 18px;color:#6b7280">Teléfono: ${esc(opts.phone)}</p>
  <a href="${esc(opts.inboxUrl)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:8px">Abrir la conversación</a>
  <p style="margin:20px 0 0;color:#9ca3af;font-size:12px">El agente sigue activo en esa conversación. ${esc(opts.companyName)}</p>
</td></tr></table></body></html>`;
    await this.send(opts.to, asked ? `WhatsApp: ${opts.who} pregunta por lo tratado en la reunión` : `WhatsApp: dudas con lo que plantea ${opts.who}`, html, [], 'Ignacio Jiménez');
    this.logger.log(`Handoff email → ${opts.to}`);
  }

  /** Al negocio: el agente no ha podido reservar una cita que la persona había pedido. */
  async sendBookingFailedEmail(opts: { to: string; primaryColor?: string; who: string; phone: string; email: string; when: string; subject: string; details: string; cause: string; fixUrl: string; inboxUrl: string }) {
    if (!this.getTransporter()) return;
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = opts.primaryColor ?? '#6366f1';
    const row = (k: string, v: string) => v ? `<tr><td style="padding:4px 12px 4px 0;color:#6b7280;white-space:nowrap;vertical-align:top">${k}</td><td style="padding:4px 0;color:#111827">${esc(v)}</td></tr>` : '';
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td style="background:#b91c1c;border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:12px;font-weight:700;text-transform:uppercase">Cita sin reservar</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:20px">${esc(opts.who)} ha pedido una cita y no se ha podido reservar</h1>
</td></tr><tr><td style="background:#fff;padding:24px 28px;border-radius:0 0 12px 12px;color:#374151;font-size:14px;line-height:1.55">
  <p style="margin:0 0 12px">Al cliente se le ha dicho que tú le confirmas la hora por WhatsApp. <strong>No tiene cita en el calendario ni ha recibido ningún correo</strong>: tienes que confirmársela tú.</p>
  <table cellpadding="0" cellspacing="0" style="margin:0 0 16px;font-size:14px">${row('Pidió', opts.when)}${row('Motivo', opts.subject)}${row('Datos', opts.details)}${row('Correo', opts.email)}${row('Teléfono', opts.phone)}</table>
  <p style="margin:0 0 18px;padding:12px 16px;background:#fef2f2;border-left:3px solid #b91c1c;border-radius:6px"><strong>Por qué ha fallado:</strong> ${esc(opts.cause)}</p>
  <a href="${esc(opts.inboxUrl)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:8px">Abrir la conversación</a>
  ${opts.fixUrl ? `<a href="${esc(opts.fixUrl)}" style="display:inline-block;margin-left:8px;color:${color};text-decoration:none;font-weight:600;font-size:14px;padding:11px 12px">Volver a conectar Google Calendar</a>` : ''}
</td></tr></table></body></html>`;
    await this.send(opts.to, `Cita sin reservar: ${opts.who}`, html, [], 'Ignacio Jiménez');
    this.logger.log(`Booking failed email → ${opts.to}`);
  }

  /** Informe de reunión creado solo desde una transcripción de Meet (`ready`) o que no se ha podido crear (`failed`). */
  async sendMeetReportEmail(opts: { to: string; primaryColor?: string; kind: 'ready' | 'failed'; title: string; client: string | null; summary: string; url: string }) {
    if (!this.getTransporter() || !opts.to) return;
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = opts.primaryColor ?? '#6366f1';
    const ok = opts.kind === 'ready';
    const client = !ok ? '' : opts.client
      ? `<p style="margin:0 0 12px"><strong>Cliente:</strong> ${esc(opts.client)}</p>`
      : `<p style="margin:0 0 12px;padding:12px 16px;background:#fffbeb;border-left:3px solid #b45309;border-radius:6px"><strong>Sin asociar a un cliente.</strong> No he podido saber con seguridad de quién es esta reunión: abre el informe, pulsa «Editar» y elige el cliente.</p>`;
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td style="background:${ok ? color : '#b91c1c'};border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:12px;font-weight:700;text-transform:uppercase">${ok ? 'Informe de reunión listo' : 'Informe de reunión sin crear'}</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:20px">${esc(opts.title)}</h1>
</td></tr><tr><td style="background:#fff;padding:24px 28px;border-radius:0 0 12px 12px;color:#374151;font-size:14px;line-height:1.55">
  <p style="margin:0 0 12px">${ok ? 'He recogido la transcripción de Google Meet y he preparado el informe. Al cliente no se le ha enviado nada: revísalo y envíalo tú cuando quieras.' : 'Había una transcripción de Google Meet y no he podido convertirla en informe. Puedes crearlo a mano pegando la transcripción.'}</p>
  ${client}
  ${opts.summary ? `<p style="margin:0 0 18px;padding:12px 16px;background:#f9fafb;border-left:3px solid ${ok ? color : '#b91c1c'};border-radius:6px">${esc(opts.summary)}</p>` : ''}
  <a href="${esc(opts.url)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:8px">${ok ? 'Abrir el informe' : 'Crear el informe a mano'}</a>
</td></tr></table></body></html>`;
    await this.send(opts.to, ok ? `Informe de reunión listo: ${opts.title}` : `Informe de reunión sin crear: ${opts.title}`, html, [], 'Ignacio Jiménez');
    this.logger.log(`Meet report email (${opts.kind}) → ${opts.to}`);
  }

  /** Crédito de la IA (Claude u OpenAI): se ha acabado (`out`), queda poco (`low`) o la clave no vale (`key`). */
  async sendAiCreditEmail(opts: { to: string; primaryColor?: string; kind: 'out' | 'low' | 'key'; balance?: number; reason?: string; backup: string; provider: string; topupUrl: string; settingsUrl: string }) {
    if (!this.getTransporter() || !opts.to) return;
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = opts.primaryColor ?? '#6366f1';
    const usd = (n: number) => `${n.toFixed(2).replace('.', ',')} US$`;
    const title = opts.kind === 'out' ? `${opts.provider} se ha quedado sin crédito` : opts.kind === 'key' ? `${opts.provider} rechaza la clave` : `Queda poco crédito en ${opts.provider}: ${usd(opts.balance ?? 0)}`;
    const what = opts.kind === 'out'
      ? `${opts.provider} ha rechazado una consulta del programa porque la cuenta no tiene crédito.`
      : opts.kind === 'key'
        ? `${opts.provider} ha rechazado una consulta del programa porque la clave guardada no es válida (caducada, borrada o mal copiada).`
        : `Según las cuentas del programa, a tu cuenta de ${opts.provider} le quedan unos ${usd(opts.balance ?? 0)}. Es una estimación: no cuenta lo gastado con esa cuenta desde otros programas.`;
    const now = opts.kind === 'low'
      ? (opts.backup ? `Si se acaba, el agente y lo demás que escribe el programa (fichas, informes, borradores de correo) seguirán con ${opts.backup}.` : 'Si se acaba, el agente dejará de contestar: a cada cliente se le dirá que se le pasa nota y te llegará un aviso. No hay IA de apoyo configurada.')
      : (opts.backup ? `<strong>Ha contestado ${opts.backup}</strong>, así que no se ha parado nada: ni el agente, ni las fichas, los informes o los borradores de correo. Es un apoyo para salir del paso: puede ir algo más lento y escribir un poco peor.`
        : '<strong>El agente no está contestando</strong>: a cada cliente se le dice que se le pasa nota. No hay IA de apoyo configurada.');
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td style="background:${opts.kind === 'low' ? '#b45309' : '#b91c1c'};border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:12px;font-weight:700;text-transform:uppercase">Inteligencia artificial</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:20px">${esc(title)}</h1>
</td></tr><tr><td style="background:#fff;padding:24px 28px;border-radius:0 0 12px 12px;color:#374151;font-size:14px;line-height:1.55">
  <p style="margin:0 0 12px">${esc(what)}</p>
  <p style="margin:0 0 16px">${now}</p>
  ${opts.reason ? `<p style="margin:0 0 18px;padding:12px 16px;background:#fef2f2;border-left:3px solid #b91c1c;border-radius:6px"><strong>Lo que ha respondido ${esc(opts.provider)}:</strong> ${esc(opts.reason)}</p>` : ''}
  <a href="${esc(opts.kind === 'key' ? opts.settingsUrl : opts.topupUrl)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:8px">${opts.kind === 'key' ? 'Cambiar la clave' : `Añadir crédito en ${esc(opts.provider)}`}</a>
  <a href="${esc(opts.settingsUrl)}" style="display:inline-block;margin-left:8px;color:${color};text-decoration:none;font-weight:600;font-size:14px;padding:11px 12px">Abrir la configuración</a>
  ${opts.kind === 'key' ? '' : '<p style="margin:18px 0 0;color:#6b7280;font-size:13px">Después de añadir crédito, anota el saldo nuevo en Configuración → Integraciones para que la cuenta vuelva a cuadrar.</p>'}
</td></tr></table></body></html>`;
    await this.send(opts.to, title, html, [], 'Ignacio Jiménez');
    this.logger.log(`AI credit email (${opts.kind}) → ${opts.to}`);
  }

  /** Ticket de soporte: al negocio cuando escribe el cliente, o al cliente cuando se le responde. */
  async sendTicketEmail(opts: { to: string; toTeam: boolean; number: number; subject: string; text: string; clientName: string; companyName: string; primaryColor?: string; link: string }) {
    if (!this.getTransporter()) return;
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = opts.primaryColor ?? '#6366f1';
    const first = String(opts.clientName ?? '').trim().split(/\s+/)[0] ?? '';
    const title = opts.toTeam ? `${esc(opts.clientName)} ha escrito en un ticket` : 'Hemos respondido a tu consulta';
    const intro = opts.toTeam ? 'El cliente ha escrito desde su portal:' : `Hola${first ? ` ${esc(first)}` : ''}, esta es nuestra respuesta:`;
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td style="background:${color};border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:12px;font-weight:700;text-transform:uppercase">Ticket nº ${opts.number}</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:20px">${title}</h1>
</td></tr><tr><td style="background:#fff;padding:24px 28px;border-radius:0 0 12px 12px;color:#374151;font-size:14px;line-height:1.55">
  <p style="margin:0 0 6px;color:#6b7280">Asunto: <strong style="color:#111827">${esc(opts.subject)}</strong></p>
  <p style="margin:0 0 12px">${intro}</p>
  <blockquote style="margin:0 0 18px;padding:12px 16px;background:#f9fafb;border-left:3px solid ${color};border-radius:6px;white-space:pre-wrap">${esc(opts.text)}</blockquote>
  <a href="${esc(opts.link)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:8px">${opts.toTeam ? 'Abrir el ticket' : 'Ver y responder'}</a>
  <p style="margin:20px 0 0;color:#9ca3af;font-size:12px">${esc(opts.companyName)}</p>
</td></tr></table></body></html>`;
    await this.send(opts.to, opts.toTeam ? `Ticket nº ${opts.number}: ${opts.subject}` : `Respuesta a tu consulta: ${opts.subject}`, html, [], opts.toTeam ? 'Ignacio Jiménez' : undefined);
    this.logger.log(`Ticket ${opts.number} → ${opts.to}`);
  }

  /** Al alumno: pago recibido y acceso al curso online activado. */
  async sendCourseAccessEmail(opts: { to: string; name: string; training: string; course: string; courseUrl?: string; companyName: string; primaryColor?: string }) {
    if (!this.getTransporter()) return;
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = opts.primaryColor ?? '#6366f1';
    const first = String(opts.name ?? '').trim().split(/\s+/)[0] ?? '';
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td style="background:${color};border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:12px;font-weight:700;text-transform:uppercase">Pago recibido</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:20px">Ya tienes acceso a «${esc(opts.course)}»</h1>
</td></tr><tr><td style="background:#fff;padding:24px 28px;border-radius:0 0 12px 12px;color:#374151;font-size:14px;line-height:1.6">
  <p style="margin:0 0 12px">Hola${first ? ` ${esc(first)}` : ''}:</p>
  <p style="margin:0 0 12px">Hemos recibido tu pago de <strong>${esc(opts.training)}</strong> y tu acceso al curso ya está activado.</p>
  ${opts.courseUrl ? `<p style="margin:0 0 20px"><a href="${esc(opts.courseUrl)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 24px;border-radius:8px">Entrar al curso</a></p>
  <p style="margin:0 0 12px;color:#6b7280;font-size:13px">Si el botón no funciona, copia esta dirección en tu navegador:<br><a href="${esc(opts.courseUrl)}" style="color:${color}">${esc(opts.courseUrl)}</a></p>` : ''}
  <p style="margin:0 0 12px">Entras con este mismo correo. Si es tu primera vez, recibirás aparte otro mensaje de la plataforma con tu contraseña; si no lo ves, mira en la carpeta de correo no deseado.</p>
  <p style="margin:0 0 4px">Si tienes cualquier problema para entrar, responde a este correo.</p>
  ${photoSignature(opts.companyName)}
</td></tr></table></body></html>`;
    await this.send(opts.to, `Ya tienes acceso a ${opts.course}`, html, [], 'Ignacio Jiménez');
    this.logger.log(`Course access email → ${opts.to}`);
  }

  /** Al alumno: recordatorio de que la formación empieza (el día antes y 2 horas antes). */
  async sendTrainingReminderEmail(opts: { to: string; name: string; training: string; when: string; kind: 'day' | '2h'; online: boolean; place: string; time: string; link: string; companyName: string; primaryColor?: string }) {
    if (!this.getTransporter()) return;
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = opts.primaryColor ?? '#6366f1';
    const first = String(opts.name ?? '').trim().split(/\s+/)[0] ?? '';
    const row = (label: string, value: string) => value ? `<tr><td style="padding:6px 16px 6px 0;color:#6b7280;font-size:13px;vertical-align:top;white-space:nowrap">${label}</td><td style="padding:6px 0;color:#111827;font-size:14px;font-weight:600">${esc(value)}</td></tr>` : '';
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td style="background:${color};border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:12px;font-weight:700;text-transform:uppercase">${opts.kind === '2h' ? 'Empezamos en 2 horas' : 'Recordatorio'}</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:20px">${esc(opts.training)}</h1>
</td></tr><tr><td style="background:#fff;padding:24px 28px;border-radius:0 0 12px 12px;color:#374151;font-size:14px;line-height:1.6">
  <p style="margin:0 0 12px">Hola${first ? ` ${esc(first)}` : ''}:</p>
  <p style="margin:0 0 16px">Te recuerdo que <strong>${esc(opts.training)}</strong> empieza <strong>${esc(opts.when)}</strong>.</p>
  <table cellpadding="0" cellspacing="0" style="margin:0 0 18px">
    ${row('Modalidad', opts.online ? 'Online' : 'Presencial')}
    ${row('Hora', opts.time)}
    ${row(opts.online ? 'Plataforma' : 'Lugar', opts.place)}
  </table>
  ${opts.link ? `<p style="margin:0 0 20px"><a href="${esc(opts.link)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 24px;border-radius:8px">${opts.online ? 'Entrar al curso' : 'Conectarme online'}</a></p>
  <p style="margin:0 0 12px;color:#6b7280;font-size:13px">Si el botón no funciona, copia esta dirección en tu navegador:<br><a href="${esc(opts.link)}" style="color:${color}">${esc(opts.link)}</a></p>` : ''}
  <p style="margin:0 0 4px">Si te surge cualquier imprevisto, responde a este correo o escríbeme por WhatsApp.</p>
  <hr style="border:none;border-top:1px solid #e5e7eb;margin:22px 0 12px">
  ${photoSignature(opts.companyName)}
</td></tr></table></body></html>`;
    await this.send(opts.to, `${opts.kind === '2h' ? 'En 2 horas' : 'Recordatorio'}: ${opts.training} empieza ${opts.when}`, html, [], 'Ignacio Jiménez');
    this.logger.log(`Training reminder (${opts.kind}) → ${opts.to}`);
  }

  /** Tarjeta sencilla para los avisos internos del agente de WhatsApp. */
  private agentNotice(color: string, kicker: string, title: string, body: string, inboxUrl: string): string {
    return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td style="background:${color};border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:12px;font-weight:700;text-transform:uppercase">${kicker}</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:20px">${title}</h1>
</td></tr><tr><td style="background:#fff;padding:24px 28px;border-radius:0 0 12px 12px;color:#374151;font-size:14px;line-height:1.55">
  ${body}
  <p style="margin:18px 0 0"><a href="${inboxUrl}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:8px">Abrir la conversación</a></p>
</td></tr></table></body></html>`;
  }

  /** Aviso al negocio: se le pasó información a alguien, se le hizo seguimiento al día siguiente y no ha contestado. */
  async sendFollowupNoReplyEmail(opts: { to: string; primaryColor?: string; who: string; phone: string; asked: string; link: string; askedAt: string; followupAt: string; delivered: boolean; inboxUrl: string }) {
    if (!this.getTransporter()) return;
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const when = (iso: string) => iso ? new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '—';
    const body = `<p style="margin:0 0 12px">Le pasé la información que pidió, al día siguiente le pregunté si la había visto y <strong>no ha contestado</strong>${opts.delivered ? '' : ' (el mensaje de seguimiento no se pudo entregar por WhatsApp)'}.</p>
  <table cellpadding="0" cellspacing="0" style="font-size:14px;margin:0 0 6px">
    <tr><td style="padding:5px 14px 5px 0;color:#6b7280;vertical-align:top;white-space:nowrap">Quién</td><td style="padding:5px 0;font-weight:600;color:#111827">${esc(opts.who)} · ${esc(opts.phone)}</td></tr>
    <tr><td style="padding:5px 14px 5px 0;color:#6b7280;vertical-align:top;white-space:nowrap">Qué pidió</td><td style="padding:5px 0">${esc(opts.asked) || '—'}</td></tr>
    <tr><td style="padding:5px 14px 5px 0;color:#6b7280;vertical-align:top;white-space:nowrap">Cuándo</td><td style="padding:5px 0">${esc(when(opts.askedAt))}</td></tr>
    <tr><td style="padding:5px 14px 5px 0;color:#6b7280;vertical-align:top;white-space:nowrap">Enlace enviado</td><td style="padding:5px 0;word-break:break-all">${esc(opts.link) || '—'}</td></tr>
    <tr><td style="padding:5px 14px 5px 0;color:#6b7280;vertical-align:top;white-space:nowrap">Seguimiento</td><td style="padding:5px 0">${esc(when(opts.followupAt))}</td></tr>
  </table>`;
    await this.send(opts.to, `Sin respuesta al seguimiento: ${opts.who}`, this.agentNotice(opts.primaryColor ?? '#6366f1', 'WhatsApp · seguimiento', `${esc(opts.who)} no ha contestado`, body, esc(opts.inboxUrl)), [], 'Ignacio Jiménez');
    this.logger.log(`Followup no-reply email → ${opts.to}`);
  }

  /** Aviso al negocio: hay que llamar por teléfono a alguien (precio / bonificación de una formación). */
  async sendPhoneCallRequestEmail(opts: { to: string; primaryColor?: string; who: string; phone: string; email?: string; company: string; about: string; when: string; isClient: boolean; pending: { who: string; phone: string; about: string; at: string }[]; inboxUrl: string }) {
    if (!this.getTransporter()) return;
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = opts.primaryColor ?? '#6366f1';
    const tel = (p: string) => `<a href="tel:${esc(p.replace(/[^\d+]/g, ''))}" style="color:${color};font-weight:700;text-decoration:none">${esc(p)}</a>`;
    const day = (iso: string) => iso ? new Date(iso).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', weekday: 'short', day: 'numeric', month: 'short' }) : '';
    const row = (l: string, v: string) => v ? `<tr><td style="padding:5px 14px 5px 0;color:#6b7280;vertical-align:top;white-space:nowrap">${l}</td><td style="padding:5px 0">${v}</td></tr>` : '';
    const others = opts.pending.length ? `<p style="margin:20px 0 6px;font-weight:700;color:#111827">Otras llamadas que siguen pendientes (${opts.pending.length})</p>
  <table cellpadding="0" cellspacing="0" style="font-size:13px;width:100%">${opts.pending.map(p => `<tr style="border-top:1px solid #e5e7eb"><td style="padding:7px 8px 7px 0;font-weight:600">${esc(p.who)}</td><td style="padding:7px 8px;white-space:nowrap">${tel(p.phone)}</td><td style="padding:7px 8px;color:#374151">${esc(p.about)}</td><td style="padding:7px 0 7px 8px;color:#6b7280;white-space:nowrap">${esc(day(p.at))}</td></tr>`).join('')}</table>` : '';
    const body = `<p style="margin:0 0 12px">Quiere que le concretes por teléfono lo de una formación. Le he dicho que le llamas tú.</p>
  <table cellpadding="0" cellspacing="0" style="font-size:14px">
    ${row('Quién', `<strong style="color:#111827">${esc(opts.who)}</strong>${opts.isClient ? ' · ya es cliente' : ''}`)}
    ${row('Teléfono', tel(opts.phone))}
    ${row('Correo', opts.email ? `<a href="mailto:${esc(opts.email)}" style="color:${color}">${esc(opts.email)}</a>` : '<span style="color:#b45309">No lo ha dado</span>')}
    ${row('Empresa', esc(opts.company))}
    ${row('Qué necesita', esc(opts.about))}
    ${row('Cuándo llamarle', esc(opts.when) || 'No lo ha dicho')}
  </table>${others}
  <p style="margin:16px 0 0;color:#6b7280;font-size:12px">Cuando le hayas llamado, márcalo en la conversación («Ya le he llamado») y dejará de salir como pendiente.</p>`;
    await this.send(opts.to, `Llamar por teléfono: ${opts.who}${opts.when ? ` (${opts.when})` : ''}`,
      this.agentNotice(color, 'WhatsApp · llamada pendiente', `Llamar a ${esc(opts.who)}`, body, esc(opts.inboxUrl)), [], 'Ignacio Jiménez');
    this.logger.log(`Phone call request email → ${opts.to}`);
  }

  /** Respuesta a un correo, escrita (o revisada) por el usuario. Devuelve el mensaje tal como salió, para archivarlo en Enviados. */
  async sendReplyEmail(opts: { to: string; subject: string; text: string; inReplyTo?: string; references?: string }): Promise<{ ok: boolean; raw?: Buffer; messageId?: string; error?: string }> {
    const transporter = this.getTransporter();
    if (!transporter) return { ok: false, error: 'El correo saliente (SMTP) no está configurado.' };
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const paragraphs = String(opts.text ?? '').trim().split(/\n{2,}/).map(p => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:20px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#1f2937;font-size:15px;line-height:1.6">
<div style="max-width:640px">${paragraphs}
<div style="margin-top:22px">${photoSignature('')}</div></div></body></html>`;
    const from = process.env.SMTP_FROM || this.config.get('SMTP_FROM') || process.env.SMTP_USER || this.config.get('SMTP_USER', '');
    const address = String(from).match(/<([^>]+)>/)?.[1] ?? String(from);
    const mail: any = {
      from: { name: process.env.SMTP_FROM_NAME || 'Ignacio Jiménez', address }, to: opts.to, subject: opts.subject, html, text: String(opts.text ?? '').trim(),
      ...(opts.inReplyTo ? { inReplyTo: opts.inReplyTo, references: [opts.references, opts.inReplyTo].filter(Boolean).join(' ') } : {}),
    };
    try {
      const info: any = await transporter.sendMail(mail);
      // Copia exacta de lo enviado, para dejarla en la carpeta de enviados del buzón.
      let raw: Buffer | undefined;
      try {
        const MailComposer = require('nodemailer/lib/mail-composer');
        raw = await new MailComposer({ ...(await this.brand(mail)), messageId: info?.messageId, date: new Date() }).compile().build();
      } catch { /* sin copia: el correo ya ha salido */ }
      this.logger.log(`Reply email → ${opts.to}`);
      return { ok: true, raw, messageId: info?.messageId };
    } catch (err: any) {
      this.logger.error(`Reply email to ${opts.to}: ${err.message}`);
      return { ok: false, error: err.message };
    }
  }

  /**
   * Correo de una secuencia de prospección: texto sencillo, firma con foto y pie de baja.
   * Lleva la cabecera de baja con un clic (RFC 8058) para que el programa de correo ofrezca «darse de baja».
   */
  async sendProspectEmail(opts: { to: string; subject: string; html: string; text: string; unsubUrl: string }): Promise<{ ok: boolean; messageId?: string; error?: string }> {
    const transporter = this.getTransporter();
    if (!transporter) return { ok: false, error: 'El correo saliente (SMTP) no está configurado.' };
    const [content, foot = ''] = opts.html.split(/(?=<p style="margin:26px 0 0)/);
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:20px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#1f2937;font-size:15px;line-height:1.6">
<div style="max-width:640px">${content}
<div style="margin-top:22px">${photoSignature('')}</div>${foot}</div></body></html>`;
    const from = process.env.SMTP_FROM || this.config.get('SMTP_FROM') || process.env.SMTP_USER || this.config.get('SMTP_USER', '');
    const address = String(from).match(/<([^>]+)>/)?.[1] ?? String(from);
    try {
      const info: any = await transporter.sendMail({
        from: { name: process.env.SMTP_FROM_NAME || 'Ignacio Jiménez', address }, to: opts.to, subject: opts.subject, html, text: opts.text,
        headers: { 'List-Unsubscribe': `<${opts.unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      });
      this.logger.log('Prospect email sent');
      return { ok: true, messageId: info?.messageId };
    } catch (err: any) {
      this.logger.error(`Prospect email: ${err.message}`);
      return { ok: false, error: String(err.message ?? 'error').slice(0, 200) };
    }
  }

  /** Aviso a Ignacio: un negocio de prospección ha respondido, ha pulsado el enlace o se ha dado de baja. */
  async sendProspectNoticeEmail(opts: { to: string; primaryColor?: string; kind: 'reply' | 'click' | 'unsub' | 'error'; business: string; detail: string; url: string }) {
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const color = opts.primaryColor || '#6366f1';
    const title = { reply: `${opts.business} ha respondido`, click: `${opts.business} ha pulsado el enlace`, unsub: `${opts.business} no quiere más correos`, error: `No se ha podido escribir a ${opts.business}` }[opts.kind];
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td style="background:${color};border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:12px;font-weight:700;text-transform:uppercase">Prospección</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:20px">${esc(title)}</h1>
</td></tr><tr><td style="background:#fff;padding:24px 28px;border-radius:0 0 12px 12px;color:#374151;font-size:14px;line-height:1.55">
  <p style="margin:0">${esc(opts.detail)}</p>
  <p style="margin:18px 0 0"><a href="${esc(opts.url)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:8px">Abrir Prospección</a></p>
</td></tr></table></body></html>`;
    await this.send(opts.to, `[Prospección] ${title}`, html, [], 'Ignacio Jiménez');
  }

  /**
   * Informe de una conversación con el agente (WhatsApp o chat de la web): quién escribe, si el agente está
   * contestando, lo que ya se sabe de su caso y la conversación, con el botón para abrirla y cogerla.
   * Si es un negocio de Prospección lo dice y añade lo que se le envió.
   */
  async sendChatReportEmail(opts: {
    to: string; primaryColor?: string; kind: 'inicio' | 'resumen'; url: string; channel: 'whatsapp' | 'web';
    agent: 'activo' | 'apagado' | 'bloqueado'; agentReplies: number;
    contact: { name: string; phone: string; email: string; company: string; business: string; city: string; kind: string; interest: string; product?: string; productWhy?: string };
    lead: { name: string; category: string; city: string; phone: string; website: string; lastSubject: string; lastSentAt: string; otherPhone: boolean } | null;
    known: { need: string; tools: string; volume: string; urgency: string; budget: string; notes: string };
    appointments: string[]; messages: { mine: boolean; text: string; at: string }[]; tz: string;
  }) {
    const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = opts.primaryColor || '#6366f1';
    const hour = (iso: string) => new Intl.DateTimeFormat('es-ES', { timeZone: opts.tz, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
    const day = (iso: string) => iso ? new Intl.DateTimeFormat('es-ES', { timeZone: opts.tz, day: 'numeric', month: 'long' }).format(new Date(iso)) : '';
    const L = opts.lead, C = opts.contact;
    const who = L?.name || C.company || C.name || C.phone || 'Un contacto nuevo';
    const via = opts.channel === 'web' ? 'el chat de la web' : 'WhatsApp';
    const title = opts.kind === 'inicio' ? `${who} está hablando con el agente por ${via}` : `Resumen de la conversación con ${who}`;
    const state = {
      activo: { bg: '#dcfce7', fg: '#166534', text: `El agente está contestando (${opts.agentReplies} ${opts.agentReplies === 1 ? 'respuesta' : 'respuestas'})` },
      apagado: { bg: '#fef3c7', fg: '#92400e', text: opts.agentReplies ? 'El agente está apagado en esta conversación' : 'El agente está apagado en esta conversación: nadie le está contestando' },
      bloqueado: { bg: '#fee2e2', fg: '#b91c1c', text: 'Contacto bloqueado: el agente ha dejado de contestarle' },
    }[opts.agent];
    const row = (label: string, value: string) => value ? `<tr><td style="padding:4px 12px 4px 0;color:#6b7280;font-size:13px;white-space:nowrap;vertical-align:top">${esc(label)}</td><td style="padding:4px 0;color:#111827;font-size:13px">${value}</td></tr>` : '';
    const join = (...v: string[]) => v.filter(Boolean).join(', ');
    const rows = [
      L ? row('Negocio', `<b>${esc(L.name)}</b>${join(L.category, L.city) ? ` · ${esc(join(L.category, L.city))}` : ''}`)
        : row('Empresa', C.company || C.business ? `<b>${esc(C.company || C.business)}</b>${C.company && join(C.business, C.city) ? ` · ${esc(join(C.business, C.city))}` : !C.company && C.city ? ` · ${esc(C.city)}` : ''}` : ''),
      row('De dónde viene', L ? 'Negocio de Prospección: le escribimos nosotros' : ''),
      row('Quién escribe', esc(C.name || 'Todavía no ha dicho su nombre')),
      row('Tipo de caso', esc(C.kind)),
      row(opts.channel === 'web' ? 'Teléfono' : 'Escribe desde', C.phone ? `<a href="tel:${esc(C.phone)}" style="color:${color}">${esc(C.phone)}</a>${L?.otherPhone ? ' <span style="color:#6b7280">(no es el teléfono público del negocio; ha llegado por el botón del correo)</span>' : ''}` : ''),
      row('Teléfono del negocio', L?.otherPhone ? esc(L.phone) : ''),
      row('Su correo', esc(C.email)),
      row('Web', L?.website ? `<a href="${esc(L.website)}" style="color:${color}">${esc(L.website.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a>` : ''),
      row('Último correo enviado', L?.lastSubject ? `«${esc(L.lastSubject)}»${L.lastSentAt ? ` · ${esc(day(L.lastSentAt))}` : ''}` : ''),
      row('Qué pide', esc(C.interest)),
      row('Lo que encaja', C.product ? `<b>${esc(C.product)}</b>${C.productWhy ? ` · ${esc(C.productWhy)}` : ''}` : ''),
      row('Cita', opts.appointments.map(esc).join('<br>')),
    ].join('');
    const notes = String(opts.known.notes ?? '').trim();
    const knownRows = notes
      ? notes.split('\n').map(l => { const m = l.match(/^([^:]{2,30}):\s*(.*)$/); return m ? row(m[1], esc(m[2])) : row('', esc(l)); }).join('')
      : [row('Problema', esc(opts.known.need)), row('Cómo lo hacen hoy', esc(opts.known.tools)), row('Equipo y volumen', esc(opts.known.volume)), row('Urgencia', esc(opts.known.urgency)), row('Presupuesto', esc(opts.known.budget))].join('');
    const chat = opts.messages.map(m => `<tr><td align="${m.mine ? 'right' : 'left'}" style="padding:3px 0">
      <div style="display:inline-block;max-width:85%;text-align:left;background:${m.mine ? '#eef2ff' : '#f3f4f6'};border-radius:10px;padding:8px 11px;font-size:13px;line-height:1.45;color:#111827">
        <span style="display:block;font-size:11px;font-weight:700;color:${m.mine ? color : '#374151'};margin-bottom:2px">${m.mine ? 'Nosotros' : 'Cliente'} · ${esc(hour(m.at))}</span>${esc(m.text).replace(/\n/g, '<br>')}</div></td></tr>`).join('');
    const h2 = (t: string) => `<p style="margin:22px 0 8px;font-size:12px;font-weight:700;text-transform:uppercase;color:#6b7280">${t}</p>`;
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td style="background:${color};border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:12px;font-weight:700;text-transform:uppercase">${L ? 'Prospección · ' : ''}${opts.channel === 'web' ? 'Chat de la web' : 'WhatsApp'}</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:20px">${esc(title)}</h1>
</td></tr><tr><td style="background:#fff;padding:22px 28px 26px;border-radius:0 0 12px 12px;color:#374151;font-size:14px;line-height:1.55">
  <p style="margin:0"><span style="display:inline-block;background:${state.bg};color:${state.fg};font-weight:700;font-size:12px;padding:5px 10px;border-radius:999px">${esc(state.text)}</span></p>
  <p style="margin:16px 0 0"><a href="${esc(opts.url)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:8px">Abrir la conversación</a></p>
  <p style="margin:8px 0 0;font-size:12px;color:#6b7280">Si quieres seguir tú, ábrela y escribe desde ahí; puedes apagar el agente en esa conversación para que no conteste a la vez.</p>
  ${h2('Quién es')}<table cellpadding="0" cellspacing="0">${rows}</table>
  ${h2('Lo que ya se sabe de su caso')}${knownRows ? `<table cellpadding="0" cellspacing="0">${knownRows}</table>` : '<p style="margin:0;font-size:13px;color:#6b7280">Todavía no ha contado nada de su caso.</p>'}
  ${h2('La conversación')}<table width="100%" cellpadding="0" cellspacing="0">${chat}</table>
</td></tr></table></body></html>`;
    await this.send(opts.to, `[${L ? 'Prospección' : opts.channel === 'web' ? 'Chat web' : 'WhatsApp'}] ${title}`, html, [], 'Ignacio Jiménez');
  }

  /** Aviso de que hay borradores de respuesta preparados en «Correos», con el principio de cada uno y lo que falta por rellenar. */
  async sendDraftsReadyEmail(opts: { to: string; primaryColor?: string; url: string; items: { who: string; address: string; client: string; subject: string; preview: string; holes: string[] }[] }) {
    const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = opts.primaryColor || '#6366f1';
    const n = opts.items.length;
    const title = n === 1 ? `Borrador listo: respuesta a ${opts.items[0].who}` : `${n} borradores de respuesta listos`;
    const cards = opts.items.map(i => `<div style="border:1px solid #e5e7eb;border-radius:10px;padding:14px 16px;margin:0 0 12px">
      <p style="margin:0;font-size:14px;color:#111827"><b>${esc(i.who)}</b> <span style="color:#6b7280;font-size:12px">${esc(i.address)}</span>
        <span style="display:inline-block;margin-left:6px;background:${i.client ? '#dcfce7' : '#e0e7ff'};color:${i.client ? '#166534' : '#3730a3'};font-weight:700;font-size:11px;padding:2px 8px;border-radius:999px">${i.client ? 'Cliente' : 'Todavía no es cliente'}</span></p>
      <p style="margin:4px 0 0;font-size:13px;color:#374151">Asunto: ${esc(i.subject)}</p>
      <p style="margin:10px 0 0;font-size:13px;line-height:1.5;color:#374151;background:#f9fafb;border-radius:8px;padding:10px 12px">${esc(i.preview).replace(/\n/g, '<br>')}${i.preview.length >= 420 ? '…' : ''}</p>
      ${i.holes.length ? `<p style="margin:10px 0 0;font-size:12px;color:#92400e"><b>Te toca rellenar:</b> ${i.holes.map(esc).join(' · ')}</p>` : ''}</div>`).join('');
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td style="background:${color};border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:12px;font-weight:700;text-transform:uppercase">Correos</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:20px">${esc(title)}</h1>
</td></tr><tr><td style="background:#fff;padding:22px 28px 26px;border-radius:0 0 12px 12px;color:#374151;font-size:14px;line-height:1.55">
  <p style="margin:0 0 16px">El agente ha preparado la respuesta. No se ha enviado nada: revísala, corrige lo que haga falta y envíala tú.</p>
  ${cards}
  <p style="margin:16px 0 0"><a href="${esc(opts.url)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:8px">Abrir Correos</a></p>
</td></tr></table></body></html>`;
    await this.send(opts.to, `[Correos] ${title}`, html, [], 'Ignacio Jiménez');
  }

  /** Correo semanal: clientes que no responden ni por WhatsApp ni por correo. */
  async sendNoContactEmail(opts: { to: string; primaryColor?: string; appUrl: string; clients: { id: string; name: string; company: string; email: string; phone: string; days: number; attempts: number; channels: string[]; last_attempt: string; last_reply: string | null }[] }) {
    if (!this.getTransporter()) return;
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const day = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long' }) : 'nunca';
    const n = opts.clients.length;
    const rows = opts.clients.map(c => `<tr style="border-top:1px solid #e5e7eb;vertical-align:top">
      <td style="padding:10px 8px 10px 0"><a href="${esc(opts.appUrl)}/clients/${esc(c.id)}" style="color:#111827;font-weight:700;text-decoration:none">${esc(c.name)}</a>${c.company ? `<br><span style="color:#6b7280;font-size:12px">${esc(c.company)}</span>` : ''}
        <br><span style="color:#6b7280;font-size:12px">${[c.phone, c.email].filter(Boolean).map(esc).join(' · ')}</span></td>
      <td style="padding:10px 8px;white-space:nowrap"><span style="display:inline-block;background:#fee2e2;color:#b91c1c;font-weight:700;font-size:12px;padding:3px 8px;border-radius:999px">${c.days} días sin responder</span></td>
      <td style="padding:10px 0 10px 8px;color:#374151;font-size:13px">${c.attempts} ${c.attempts === 1 ? 'intento' : 'intentos'} por ${esc(c.channels.join(' y '))}<br><span style="color:#6b7280">Último intento: ${esc(day(c.last_attempt))} · Su última respuesta: ${esc(day(c.last_reply))}</span></td></tr>`).join('');
    const body = n
      ? `<p style="margin:0 0 14px">${n === 1 ? 'Este cliente no ha contestado' : `Estos ${n} clientes no han contestado`} ni por WhatsApp ni por correo desde hace una semana o más:</p>
  <table cellpadding="0" cellspacing="0" width="100%" style="font-size:14px">${rows}</table>
  <p style="margin:16px 0 0;color:#6b7280;font-size:12px">Salen de la lista solos en cuanto contestan. Si a alguno ya no hay que perseguirle, márcalo como «Congelado» o «No quiere la formación» en su ficha.</p>`
      : '<p style="margin:0">Esta semana no hay ningún cliente en «no contacto».</p>';
    const color = opts.primaryColor ?? '#6366f1';
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;margin:0 auto"><tr><td style="background:#b91c1c;border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:12px;font-weight:700;text-transform:uppercase">Resumen semanal</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:20px">${n ? `${n} ${n === 1 ? 'cliente' : 'clientes'} en NO CONTACTO` : 'Ningún cliente en no contacto'}</h1>
</td></tr><tr><td style="background:#fff;padding:24px 28px;border-radius:0 0 12px 12px;color:#374151;font-size:14px;line-height:1.55">
  ${body}
  <p style="margin:18px 0 0"><a href="${esc(opts.appUrl)}/clients" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:8px">Ver clientes</a></p>
</td></tr></table></body></html>`;
    await this.send(opts.to, n ? `NO CONTACTO: ${n} ${n === 1 ? 'cliente no responde' : 'clientes no responden'}` : 'NO CONTACTO: ninguno esta semana', html, [], 'Ignacio Jiménez');
    this.logger.log(`No-contact weekly email → ${opts.to} (${n})`);
  }

  /** Aviso de seguridad: el agente ha bloqueado a un contacto, o un cliente no ha conseguido verificar su identidad. */
  async sendSecurityAlertEmail(opts: { to: string; primaryColor?: string; kind: 'blocked' | 'verify_failed'; who: string; phone: string; isClient: boolean; reason: string; detail: string; inboxUrl: string }) {
    if (!this.getTransporter()) return;
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const blocked = opts.kind === 'blocked';
    const body = `<p style="margin:0 0 12px"><strong>${esc(opts.reason)}.</strong></p>
  <p style="margin:0 0 12px">${blocked
    ? 'He bloqueado a este número: el agente ya no le contesta. Sus mensajes siguen llegando a la bandeja. Si ha sido un error, vuelve a activar el agente en su conversación y quedará desbloqueado.'
    : 'Le he dicho que un responsable se pondrá en contacto con él y no le he dado ningún dato. Sin verificación el agente no enseña facturas ni presupuestos; podrá volver a intentarlo dentro de una hora.'}</p>
  ${opts.detail ? `<blockquote style="margin:0 0 6px;padding:12px 16px;background:#f9fafb;border-left:3px solid #dc2626;border-radius:6px;white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px">${esc(opts.detail)}</blockquote>` : ''}
  <p style="margin:8px 0 0;color:#6b7280">${esc(opts.who)} · ${esc(opts.phone)} · ${opts.isClient ? 'es cliente' : 'no es cliente'}</p>`;
    await this.send(opts.to, blocked ? `Contacto bloqueado en WhatsApp: ${opts.who}` : `No se ha podido verificar a ${opts.who}`,
      this.agentNotice(opts.primaryColor ?? '#6366f1', 'WhatsApp · seguridad', blocked ? `He bloqueado a ${esc(opts.who)}` : `${esc(opts.who)} no ha podido verificarse`, body, esc(opts.inboxUrl)), [], 'Ignacio Jiménez');
    this.logger.log(`Security alert (${opts.kind}) → ${opts.to}`);
  }

  /** Aviso al negocio: alguien ha dicho que no le interesa y ha explicado por qué. */
  async sendNoInterestEmail(opts: { to: string; primaryColor?: string; who: string; phone: string; about: string; reason: string; detail: string; inboxUrl: string }) {
    if (!this.getTransporter()) return;
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const body = `<p style="margin:0 0 12px">Ha dicho que no le interesa${opts.about ? ` <strong>${esc(opts.about)}</strong>` : ''} y le he preguntado el motivo.</p>
  <p style="margin:0 0 6px"><strong>Motivo:</strong> ${esc(opts.reason)}</p>
  <blockquote style="margin:0 0 6px;padding:12px 16px;background:#f9fafb;border-left:3px solid ${opts.primaryColor ?? '#6366f1'};border-radius:6px;white-space:pre-wrap">${esc(opts.detail)}</blockquote>
  <p style="margin:8px 0 0;color:#6b7280">${esc(opts.who)} · ${esc(opts.phone)}</p>`;
    await this.send(opts.to, `No le interesa (${opts.reason.toLowerCase()}): ${opts.who}`, this.agentNotice(opts.primaryColor ?? '#6366f1', 'WhatsApp · motivo', `Por qué no le interesa a ${esc(opts.who)}`, body, esc(opts.inboxUrl)), [], 'Ignacio Jiménez');
    this.logger.log(`No-interest email → ${opts.to}`);
  }

  /** Aviso al negocio: el agente de WhatsApp ha inscrito a alguien en una formación. */
  async sendEnrollmentEmail(opts: { to: string; primaryColor?: string; who: string; phone: string; training: string; invoice?: string; amount?: string; newClient: boolean; projectUrl: string }) {
    if (!this.getTransporter()) return;
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = opts.primaryColor ?? '#6366f1';
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td style="background:${color};border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:12px;font-weight:700;text-transform:uppercase">Nueva inscripción por WhatsApp</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:20px">${esc(opts.who)} se ha apuntado a «${esc(opts.training)}»</h1>
</td></tr><tr><td style="background:#fff;padding:24px 28px;border-radius:0 0 12px 12px;color:#374151;font-size:14px;line-height:1.55">
  <p style="margin:0 0 12px">El agente le ha dado de alta como alumno${opts.newClient ? ' y lo ha creado como cliente nuevo' : ''}.</p>
  <p style="margin:0 0 12px">${opts.invoice ? `Se le ha enviado por correo la factura <strong>${esc(opts.invoice)}</strong> (${esc(opts.amount ?? '')}) con el enlace de pago. Todavía no ha pagado: la factura figura como enviada.` : 'La formación es gratuita: no se ha emitido factura.'}</p>
  <p style="margin:0 0 18px;color:#6b7280">Teléfono: ${esc(opts.phone)}</p>
  <a href="${esc(opts.projectUrl)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:8px">Ver la formación</a>
</td></tr></table></body></html>`;
    await this.send(opts.to, `Inscripción: ${opts.who} → ${opts.training}`, html, [], 'Ignacio Jiménez');
    this.logger.log(`Enrollment email → ${opts.to}`);
  }

  /** Aviso al negocio: el agente de WhatsApp ha captado un lead. */
  async sendNewLeadEmail(opts: {
    to: string; companyName: string; primaryColor?: string;
    name: string; email: string; phone: string; subject: string;
    inboxUrl: string;
    pipeline: string; pipelineTag: string; origin?: string; pending?: boolean;
    systemeOk: boolean; systemeCreated?: boolean; systemeError?: string; systemeMissingTags?: string[]; systemeUrl?: string;
  }) {
    if (!this.getTransporter()) return;
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = opts.primaryColor ?? '#6366f1';
    const row = (label: string, value: string) => value
      ? `<tr><td style="color:#6b7280;padding:4px 0;width:110px">${label}</td><td style="font-weight:600;color:#111827">${esc(value)}</td></tr>` : '';
    const html = `
<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 16px"><tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">
  <tr><td style="background:${color};border-radius:12px 12px 0 0;padding:28px 36px">
    <p style="margin:0;color:rgba(255,255,255,0.85);font-size:13px;font-weight:600;text-transform:uppercase">WhatsApp</p>
    <h1 style="margin:6px 0 0;color:#fff;font-size:22px;font-weight:700">Nuevo lead: ${esc(opts.name)}</h1>
  </td></tr>
  <tr><td style="background:#fff;padding:36px;border-radius:0 0 12px 12px">
    <p style="margin:0 0 20px;color:#374151;font-size:15px">El agente de WhatsApp ha recogido los datos de una persona interesada ${opts.pending ? 'y los ha dejado en la ficha de la conversación.' : 'y ya es cliente.'}</p>
    <div style="border-radius:10px;padding:14px 18px;margin-bottom:16px;font-size:14px;${opts.pending ? 'background:#fffbeb;border:1px solid #fde68a;color:#92400e' : opts.systemeOk ? 'background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46' : 'background:#fef2f2;border:1px solid #fecaca;color:#991b1b'}">
      ${opts.pending
        ? `<strong>Pendiente de convertir en cliente.</strong> No se ha enviado a Systeme.io: se enviará cuando lo conviertas desde la conversación.<br>Pipeline que propone el agente: <strong>${esc(opts.pipeline)}</strong>`
        : opts.systemeOk
        ? `<strong>Enviado a Systeme.io</strong> (${opts.systemeCreated ? 'contacto nuevo' : 'el contacto ya existía'}) · Pipeline: <strong>${esc(opts.pipeline)}</strong> · etiqueta ${esc(opts.pipelineTag)}${opts.systemeMissingTags?.length ? `<br>No se ha podido poner la etiqueta: ${esc(opts.systemeMissingTags.join(', '))}` : ''}`
        : `<strong>NO se ha enviado a Systeme.io</strong>: ${esc(opts.systemeError ?? 'error desconocido')}<br>Pipeline que le corresponde: <strong>${esc(opts.pipeline)}</strong>`}
    </div>
    <div style="background:#f9fafb;border-radius:10px;padding:20px;border:1px solid #e5e7eb;margin-bottom:24px">
      <table style="width:100%;font-size:14px">
        ${row('Nombre', opts.name)}${row('Teléfono', opts.phone)}${row('Email', opts.email)}${row('Interés', opts.subject)}${row('Pipeline', opts.pipeline)}${row('Origen', opts.origin ?? 'WhatsApp directo')}
      </table>
    </div>
    <a href="${esc(opts.inboxUrl)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:8px;margin-right:8px">Abrir la conversación</a>
    ${opts.systemeUrl ? `<a href="${esc(opts.systemeUrl)}" style="display:inline-block;color:${color};text-decoration:none;font-weight:600;font-size:14px;padding:11px 12px">Ver en Systeme.io</a>` : ''}
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0">
    <p style="margin:0;color:#9ca3af;font-size:13px">${esc(opts.companyName)}</p>
  </td></tr>
</table></td></tr></table></body></html>`;
    await this.send(opts.to, opts.pending ? `Nuevo lead por WhatsApp: ${opts.name} (pendiente de convertir)` : `Cliente de WhatsApp: ${opts.name} → ${opts.pipeline}${opts.systemeOk ? ' (enviado a Systeme.io)' : ' (NO enviado a Systeme.io)'}`, html, [], 'Ignacio Jiménez');
    this.logger.log(`New lead email → ${opts.to}`);
  }

  /** Aviso diario al negocio: proyectos y fases que vencen pronto o van con retraso. */
  async sendProjectDeadlinesEmail(opts: {
    to: string; companyName: string; primaryColor?: string; appUrl: string;
    items: { project_id: string; project: string; client: string; what: string; date: string; days: number; link?: string }[];
  }) {
    if (!this.getTransporter()) return;
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = opts.primaryColor ?? '#6366f1';
    const when = (d: number) => d === 0 ? 'Hoy' : d === 1 ? 'Mañana' : d > 1 ? `En ${d} días` : d === -1 ? 'Venció ayer' : `Retraso de ${-d} días`;
    const fmt = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('es-ES', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }); };
    const rows = opts.items.map(i => `<tr style="border-top:1px solid #e5e7eb;vertical-align:top">
      <td style="padding:10px 8px;white-space:nowrap;font-weight:700;color:${i.days < 0 ? '#b91c1c' : i.days <= 1 ? '#b45309' : '#111827'}">${when(i.days)}</td>
      <td style="padding:10px 8px"><a href="${esc(opts.appUrl)}${i.link ? esc(i.link) : `/projects/${esc(i.project_id)}`}" style="color:#111827;font-weight:600;text-decoration:none">${esc(i.project)}</a>${i.client ? `<br><span style="color:#6b7280;font-size:12px">${esc(i.client)}</span>` : ''}</td>
      <td style="padding:10px 8px;color:#374151">${esc(i.what)}</td>
      <td style="padding:10px 8px;color:#6b7280;white-space:nowrap">${esc(fmt(i.date))}</td></tr>`).join('');
    const late = opts.items.filter(i => i.days < 0).length;
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:720px;margin:0 auto"><tr><td style="background:${color};border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:13px;font-weight:600;text-transform:uppercase">Proyectos y reuniones</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:21px">Fechas y plazos próximos</h1>
</td></tr><tr><td style="background:#fff;padding:24px 28px;border-radius:0 0 12px 12px">
  <table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;border-collapse:collapse">${rows}</table>
  <p style="margin:20px 0 0;color:#9ca3af;font-size:12px">Avisos: una semana antes, tres días antes, la víspera, el mismo día y cada semana si hay retraso. Solo proyectos sin terminar. ${esc(opts.companyName)}</p>
</td></tr></table></body></html>`;
    const subject = late
      ? `Proyectos: ${late} ${late === 1 ? 'entrega con retraso' : 'entregas con retraso'}${opts.items.length > late ? ` y ${opts.items.length - late} próximas` : ''}`
      : `Proyectos: ${opts.items.length} ${opts.items.length === 1 ? 'entrega próxima' : 'entregas próximas'}`;
    await this.send(opts.to, subject, html, [], 'Ignacio Jiménez');
    this.logger.log(`Project deadlines email → ${opts.to} (${opts.items.length})`);
  }

  /** Informe de reunión a los participantes: resumen, tareas y fechas en el cuerpo, y el PDF adjunto. */
  async sendMeetingReportEmail(opts: { to: string[]; report: any; message?: string; primaryColor?: string; pdf?: Buffer }): Promise<{ ok: boolean; error?: string }> {
    const transporter = this.getTransporter();
    if (!transporter) return { ok: false, error: 'El correo saliente (SMTP) no está configurado en Ajustes → Integraciones.' };
    const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const r = opts.report ?? {};
    const color = opts.primaryColor ?? '#6366f1';
    const d = (v: string) => /^\d{4}-\d{2}-\d{2}/.test(v ?? '') ? new Date(Date.UTC(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8, 10))).toLocaleDateString('es-ES', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }) + v.slice(10) : (v ?? '');
    const h = (t: string) => `<h2 style="font-size:15px;color:${color};margin:22px 0 8px">${t}</h2>`;
    const year = /^\d{4}/.test(r.meeting_date ?? '') ? Number(String(r.meeting_date).slice(0, 4)) : undefined;
    const agreed = [...(r.key_points ?? []), ...(r.decisions ?? [])].filter(Boolean).map((k: string) => {
      const m = /^([^:]{2,40}):\s*(.+)$/s.exec(String(k));
      return `<li style="margin-bottom:5px">${m ? `<strong>${esc(m[1])}:</strong> ${esc(m[2])}` : esc(k)}</li>`;
    }).join('');
    const steps = meetingSteps(r).map((x, n) => `<tr style="border-top:1px solid #e5e7eb;vertical-align:top"><td style="padding:8px 8px 8px 0;color:#9ca3af">${n + 1}</td><td style="padding:8px">${esc(x.what)}</td><td style="padding:8px;white-space:nowrap">${esc(x.who) || '—'}</td><td style="padding:8px 0 8px 8px;font-weight:600;white-space:nowrap">${esc(shortMeetingDate(x.due, year)) || '—'}</td></tr>`).join('');
    const people = (r.participants ?? []).filter((p: any) => p.name).map((p: any) => `${esc(p.name)}${p.role ? ` (${esc(p.role)})` : ''}`).join(', ');
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#374151;font-size:14px;line-height:1.55">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;margin:0 auto"><tr><td style="background:${color};border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:12px;font-weight:700;text-transform:uppercase">Informe de reunión</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:20px">${esc(r.title)}</h1>
  ${r.meeting_date ? `<p style="margin:4px 0 0;color:rgba(255,255,255,.85);font-size:13px">${esc(d(r.meeting_date))}</p>` : ''}
</td></tr><tr><td style="background:#fff;padding:24px 28px;border-radius:0 0 12px 12px">
  ${opts.message ? `<p style="margin:0 0 16px;white-space:pre-wrap">${esc(opts.message)}</p>` : ''}
  ${people ? `<p style="margin:0 0 4px;color:#6b7280;font-size:13px"><strong style="color:#374151">Asistentes:</strong> ${people}</p>` : ''}
  ${r.summary ? h('En resumen') + String(r.summary).split(/\n+/).map((p: string) => `<p style="margin:0 0 8px">${esc(p)}</p>`).join('') : ''}
  ${agreed ? h('Lo que hemos acordado') + `<ul style="margin:0;padding-left:18px">${agreed}</ul>` : ''}
  ${steps ? h('Próximos pasos') + `<table cellpadding="0" cellspacing="0" width="100%" style="font-size:14px"><tr style="text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase"><th style="padding:0 8px 6px 0">#</th><th style="padding:0 8px 6px">Qué</th><th style="padding:0 8px 6px">Quién</th><th style="padding:0 0 6px 8px">Antes del</th></tr>${steps}</table>` : ''}
  <p style="margin:24px 0 12px;color:#9ca3af;font-size:12px">${opts.pdf ? 'El informe completo va adjunto en PDF.' : ''}</p>
  ${photoSignature('')}
</td></tr></table></body></html>`;
    const from = process.env.SMTP_FROM || this.config.get('SMTP_FROM') || process.env.SMTP_USER || this.config.get('SMTP_USER', '');
    const address = String(from).match(/<([^>]+)>/)?.[1] ?? String(from);
    const slug = String(r.title || 'reunion').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'reunion';
    try {
      await transporter.sendMail({
        from: { name: 'Ignacio Jiménez', address }, to: opts.to, subject: `Informe de reunión: ${r.title ?? ''}`.trim(), html,
        attachments: opts.pdf ? [{ filename: `informe-${slug}.pdf`, content: opts.pdf, contentType: 'application/pdf' }] : [],
      });
      this.logger.log(`Meeting report email → ${opts.to.length} destinatarios`);
      return { ok: true };
    } catch (err: any) {
      this.logger.error(`Meeting report email: ${err.message}`);
      return { ok: false, error: `El servidor de correo ha rechazado el envío: ${err.message}` };
    }
  }

  async sendQuoteSignedConfirmationEmail(opts: {
    to: string;
    clientName: string;
    quoteNumber: string;
    acceptedAt: string;
    companyName: string;
    primaryColor?: string;
  }) {
    if (!this.getTransporter()) return;
    const color = opts.primaryColor ?? '#6366f1';
    const fecha = new Date(opts.acceptedAt).toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'medium' });

    const html = `
<!DOCTYPE html><html lang="es">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 16px">
<tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">
  <tr><td style="background:${color};border-radius:12px 12px 0 0;padding:28px 36px">
    <p style="margin:0;color:rgba(255,255,255,0.85);font-size:13px;font-weight:600;text-transform:uppercase">${esc(opts.companyName)}</p>
    <h1 style="margin:6px 0 0;color:#fff;font-size:22px;font-weight:700">✓ Presupuesto aceptado</h1>
  </td></tr>
  <tr><td style="background:#fff;padding:36px;border-radius:0 0 12px 12px">
    <p style="margin:0 0 16px;color:#374151;font-size:15px">Hola <strong>${esc(opts.clientName)}</strong>,</p>
    <p style="margin:0 0 24px;color:#374151;font-size:15px;line-height:1.6">
      Hemos recibido tu aceptación del presupuesto <strong>${esc(opts.quoteNumber)}</strong>.
      A continuación se muestran los datos de tu firma digital:
    </p>
    <div style="background:#f9fafb;border-radius:10px;padding:20px;border:1px solid #e5e7eb;margin-bottom:24px">
      <p style="margin:0 0 10px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#9ca3af">Certificado de aceptación</p>
      <table style="width:100%;font-size:14px">
        <tr><td style="color:#6b7280;padding:4px 0;width:140px">Aceptado por:</td><td style="font-weight:600;color:#111827">${esc(opts.clientName)}</td></tr>
        <tr><td style="color:#6b7280;padding:4px 0">Presupuesto:</td><td style="font-family:monospace;color:#374151">${esc(opts.quoteNumber)}</td></tr>
        <tr><td style="color:#6b7280;padding:4px 0">Fecha y hora:</td><td style="color:#374151">${fecha}</td></tr>
      </table>
    </div>
    <p style="margin:0 0 4px;color:#374151;font-size:14px">
      Nos pondremos en contacto contigo para coordinar los próximos pasos. ¡Gracias por confiar en nosotros!
    </p>
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0">
    <p style="margin:0;color:#9ca3af;font-size:13px">Un saludo,<br><strong style="color:#374151">${esc(opts.companyName)}</strong></p>
  </td></tr>
</table>
</td></tr>
</table>
</body></html>`;

    await this.send(opts.to, `✓ Confirmación de aceptación — ${opts.quoteNumber}`, html);
    this.logger.log(`Quote signed confirmation → ${opts.to} (${opts.quoteNumber})`);
  }

  async sendPaymentConfirmation(opts: {
    to: string; clientName: string; invoiceNumber: string;
    total: number; currency: string; companyName: string;
  }) {
    if (!this.getTransporter()) return;
    const amount = new Intl.NumberFormat('es-ES', { style: 'currency', currency: opts.currency }).format(opts.total);
    await this.send(opts.to, `✅ Pago recibido — ${opts.invoiceNumber}`,
      `<p>Hola ${esc(opts.clientName)},</p>
       <p>Hemos recibido correctamente tu pago de <strong>${amount}</strong> para la factura <strong>${esc(opts.invoiceNumber)}</strong>. ¡Muchas gracias!</p>
       <p>Un saludo,<br><strong>${esc(opts.companyName)}</strong></p>`,
    );
  }

  async sendPasswordResetEmail(to: string, resetLink: string) {
    if (!this.getTransporter()) return;
    await this.send(to, 'Recupera tu contraseña de factuIGN',
      `<p>Hemos recibido una solicitud para restablecer tu contraseña.</p>
       <p><a href="${resetLink}" style="display:inline-block;padding:10px 20px;background:#4f46e5;color:#fff;border-radius:8px;text-decoration:none;">Crear nueva contraseña</a></p>
       <p>Si no has solicitado esto, puedes ignorar este email — tu contraseña actual seguirá funcionando.</p>
       <p style="color:#888;font-size:12px;">Este enlace caduca en 1 hora.</p>`,
    );
  }

  /**
   * Correos de las instalaciones de clientes (alta, bienvenida, avisos de la prueba, borrado, cobro).
   * Devuelve si el correo salió: el borrado de una prueba depende de que el aviso previo se haya enviado.
   */
  async sendSaasEmail(opts: { to: string; subject: string; kicker: string; title: string; paragraphs: string[]; button?: { label: string; url: string }; note?: string; tone?: 'normal' | 'warning' }): Promise<boolean> {
    const transporter = this.getTransporter();
    if (!transporter) { this.logger.warn(`SMTP no disponible — correo de instalación no enviado a ${opts.to}`); return false; }
    const esc = (v: string) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const color = opts.tone === 'warning' ? '#b91c1c' : '#6366f1';
    // Los párrafos admiten <strong>; el resto se escapa.
    const para = (p: string) => esc(p).replace(/&lt;(\/?)strong&gt;/g, '<$1strong>');
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td style="background:${color};border-radius:12px 12px 0 0;padding:24px 28px">
  <p style="margin:0;color:rgba(255,255,255,.85);font-size:12px;font-weight:700;text-transform:uppercase">${esc(opts.kicker)}</p>
  <h1 style="margin:6px 0 0;color:#fff;font-size:20px">${esc(opts.title)}</h1>
</td></tr><tr><td style="background:#fff;padding:24px 28px;border-radius:0 0 12px 12px;color:#374151;font-size:14px;line-height:1.6">
  ${opts.paragraphs.map(p => `<p style="margin:0 0 12px">${para(p)}</p>`).join('\n  ')}
  ${opts.button ? `<p style="margin:18px 0 6px"><a href="${esc(opts.button.url)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:8px">${esc(opts.button.label)}</a></p>
  <p style="margin:0 0 12px;color:#9ca3af;font-size:12px;word-break:break-all">Si el botón no funciona, copia esta dirección: ${esc(opts.button.url)}</p>` : ''}
  ${opts.note ? `<p style="margin:16px 0 0;color:#6b7280;font-size:12px">${para(opts.note)}</p>` : ''}
</td></tr></table></body></html>`;
    const from = process.env.SMTP_FROM || this.config.get('SMTP_FROM') || process.env.SMTP_USER || this.config.get('SMTP_USER', '');
    try {
      const address = String(from).match(/<([^>]+)>/)?.[1] ?? String(from);
      await transporter.sendMail({ from: { name: process.env.SMTP_FROM_NAME || 'Ignacio Jiménez', address }, to: opts.to, subject: opts.subject, html });
      this.logger.log(`Instalación: «${opts.subject}» → ${opts.to}`);
      return true;
    } catch (err: any) {
      this.logger.error(`Correo de instalación a ${opts.to}: ${err.message}`);
      return false;
    }
  }

  private async send(to: string, subject: string, html: string, attachments: Attachment[] = [], fromName?: string) {
    const transporter = this.getTransporter();
    if (!transporter) {
      this.logger.warn(`SMTP no disponible — email no enviado a ${to}`);
      return;
    }
    const from = process.env.SMTP_FROM || this.config.get('SMTP_FROM') || process.env.SMTP_USER || this.config.get('SMTP_USER', '');
    try {
      // Con nombre visible, el buzón muestra ese nombre en lugar de la parte local de la dirección («hi»).
      const address = String(from).match(/<([^>]+)>/)?.[1] ?? String(from);
      // Siempre con nombre visible: sin él, el remitente sale como «hi» y Gmail lo trata peor.
      const name = fromName || process.env.SMTP_FROM_NAME || 'Ignacio Jiménez';
      await transporter.sendMail({ from: { name, address }, to, subject, html, attachments });
    } catch (err: any) {
      this.logger.error(`Email to ${to}: ${err.message}`);
    }
  }
}
