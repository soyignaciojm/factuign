import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Punto único de integración con la API de YCloud (BSP de WhatsApp Business API).
 * Todo módulo que necesite enviar/recibir WhatsApp (inbox, facturación, broadcasts
 * futuros) debe pasar por aquí en vez de llamar a axios directamente.
 */
@Injectable()
export class YCloudProviderService {
  private readonly logger = new Logger(YCloudProviderService.name);
  private readonly BASE = 'https://api.ycloud.com/v2';

  constructor(private readonly config: ConfigService) {}

  // process.env primero: AdminConfigService.updateEnvVars() lo actualiza en caliente
  // al guardar credenciales desde Ajustes → Integraciones, pero ConfigService cachea
  // el valor validado en el arranque y nunca refleja ese cambio sin reiniciar el proceso.
  private headers() {
    const key = process.env.YCLOUD_API_KEY || this.config.get<string>('YCLOUD_API_KEY');
    if (!key) throw new BadRequestException('YCloud no configurado. Añade YCLOUD_API_KEY en Ajustes → Integraciones.');
    return { 'X-API-Key': key, 'Content-Type': 'application/json' };
  }

  get fromNumber(): string {
    return process.env.YCLOUD_PHONE_NUMBER_ID
      || this.config.get<string>('YCLOUD_PHONE_NUMBER_ID')
      || process.env.YCLOUD_WHATSAPP_NUMBER
      || this.config.get<string>('YCLOUD_WHATSAPP_NUMBER', '');
  }

  /** POST a /whatsapp/messages con logging del cuerpo de error real de YCloud (axios oculta err.response.data). */
  private async postMessage(payload: Record<string, unknown>) {
    // Chat de la web: no hay nada que mandar a WhatsApp. El mensaje ya queda guardado en la conversación
    // y el visitante lo recibe porque su chat lo consulta.
    if (String(payload.to ?? '').startsWith('web:')) return `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      const res = await axios.post(`${this.BASE}/whatsapp/messages`, payload, { headers: this.headers() });
      return res.data?.id as string | undefined;
    } catch (err: any) {
      this.logger.error(`YCloud sendMessage error (type=${payload.type}): ${JSON.stringify(err.response?.data ?? err.message)}`);
      throw err;
    }
  }

  /** Marca un mensaje entrante como leído (doble check azul en el móvil del cliente). */
  /** Saldo de la cuenta de YCloud. */
  async getBalance(): Promise<{ amount: number; currency: string }> {
    const res = await axios.get(`${this.BASE}/balance`, { headers: this.headers(), timeout: 10_000 });
    return res.data;
  }

  /** Un mensaje enviado, tal como lo tiene YCloud ahora (estado y precio definitivo). */
  async getMessage(id: string): Promise<any> {
    const res = await axios.get(`${this.BASE}/whatsapp/messages/${encodeURIComponent(id)}`, { headers: this.headers(), timeout: 10_000 });
    return res.data;
  }

  async markAsRead(inboundMessageId: string) {
    await axios.post(`${this.BASE}/whatsapp/inboundMessages/${inboundMessageId}/markAsRead`, {}, { headers: this.headers() });
  }

  /**
   * Marca el mensaje como leído y muestra «escribiendo…» en el móvil del cliente.
   * WhatsApp lo quita solo al entregarse la respuesta o a los 25 segundos.
   */
  async showTyping(inboundMessageId: string) {
    await axios.post(`${this.BASE}/whatsapp/inboundMessages/${inboundMessageId}/typingIndicator`, {}, { headers: this.headers() });
  }

  /* ── Mensajes ────────────────────────────────────────────── */
  async sendText(to: string, text: string, from = this.fromNumber) {
    return this.postMessage({ from, to, type: 'text', text: { body: text } });
  }

  /**
   * Plantilla con botones de respuesta rápida. `payloads[i]` es lo que devuelve WhatsApp cuando el cliente
   * pulsa el botón i (llega en el entrante como `button.payload`).
   */
  async sendTemplateWithButtons(to: string, templateName: string, params: string[], payloads: string[], language = 'es_ES', from = this.fromNumber) {
    const components: any[] = [];
    if (params.length) components.push({ type: 'body', parameters: params.map(p => ({ type: 'text', text: p })) });
    payloads.forEach((payload, i) => components.push({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload }] }));
    return this.postMessage({
      from, to, type: 'template',
      template: { name: templateName, language: { code: language, policy: 'deterministic' }, components },
    });
  }

  /**
   * Plantilla completa: variables del cuerpo, cabecera con imagen/vídeo/documento y botones de respuesta rápida.
   * Es la que usan las campañas; las otras dos se mantienen para el resto del programa.
   */
  async sendTemplateFull(to: string, templateName: string, opts: { params?: string[]; header?: { type: 'image' | 'video' | 'document'; link: string }; payloads?: string[]; language?: string }, from = this.fromNumber) {
    const components: any[] = [];
    if (opts.header?.link) components.push({ type: 'header', parameters: [{ type: opts.header.type, [opts.header.type]: { link: opts.header.link } }] });
    if (opts.params?.length) components.push({ type: 'body', parameters: opts.params.map(p => ({ type: 'text', text: p })) });
    (opts.payloads ?? []).forEach((payload, i) => components.push({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload }] }));
    return this.postMessage({
      from, to, type: 'template',
      template: { name: templateName, language: { code: opts.language ?? 'es_ES', policy: 'deterministic' }, components },
    });
  }

  async sendTemplate(to: string, templateName: string, params: string[], language = 'es_ES', from = this.fromNumber) {
    const components = params.length > 0 ? [{
      type: 'body',
      parameters: params.map(p => ({ type: 'text', text: p })),
    }] : [];

    return this.postMessage({
      from, to, type: 'template',
      template: { name: templateName, language: { code: language, policy: 'deterministic' }, components },
    });
  }

  /** Envía un mensaje multimedia (imagen/audio/documento) por URL o media_id ya subido a YCloud. */
  async sendMedia(to: string, type: 'image' | 'audio' | 'document' | 'video', mediaUrlOrId: string, caption?: string, from = this.fromNumber) {
    const isUrl = /^https?:\/\//.test(mediaUrlOrId);
    const mediaPayload: Record<string, unknown> = isUrl ? { link: mediaUrlOrId } : { id: mediaUrlOrId };
    if (caption && type !== 'audio') mediaPayload.caption = caption;
    // Un audio en OGG/Opus se envía como nota de voz (con la onda), no como archivo adjunto.
    if (type === 'audio' && isUrl && /\.(ogg|opus)(\?|$)/i.test(mediaUrlOrId)) mediaPayload.voice = true;

    return this.postMessage({ from, to, type, [type]: mediaPayload });
  }

  /** Mensaje interactivo con botones de respuesta rápida (1-3). */
  async sendInteractiveButtons(to: string, params: {
    bodyText: string; headerText?: string; footerText?: string;
    buttons: { id: string; title: string }[];
  }, from = this.fromNumber) {
    return this.postMessage({
      from, to, type: 'interactive',
      interactive: {
        type: 'button',
        ...(params.headerText ? { header: { type: 'text', text: params.headerText } } : {}),
        body: { text: params.bodyText },
        ...(params.footerText ? { footer: { text: params.footerText } } : {}),
        action: { buttons: params.buttons.map(b => ({ type: 'reply', reply: { id: b.id, title: b.title } })) },
      },
    });
  }

  /** Mensaje interactivo con lista desplegable (hasta 10 filas en total). */
  async sendInteractiveList(to: string, params: {
    bodyText: string; buttonLabel: string; headerText?: string; footerText?: string;
    sections: { title?: string; rows: { id: string; title: string; description?: string }[] }[];
  }, from = this.fromNumber) {
    return this.postMessage({
      from, to, type: 'interactive',
      interactive: {
        type: 'list',
        ...(params.headerText ? { header: { type: 'text', text: params.headerText } } : {}),
        body: { text: params.bodyText },
        ...(params.footerText ? { footer: { text: params.footerText } } : {}),
        action: {
          button: params.buttonLabel,
          sections: params.sections.map(s => ({
            title: s.title,
            rows: s.rows.map(r => ({ id: r.id, title: r.title, description: r.description })),
          })),
        },
      },
    });
  }

  /* ── Firma de los avisos entrantes ──────────────────────── */
  private hookSecrets: { list: string[]; at: number } | null = null;

  /**
   * Secretos con los que YCloud firma sus avisos. Si `YCLOUD_WEBHOOK_SECRET` está puesto, manda ese;
   * si no, se piden a YCloud con la clave de la API (cada punto de aviso tiene el suyo) y se guardan una hora.
   */
  private async webhookSecrets(refresh = false): Promise<string[]> {
    const fixed = String(process.env.YCLOUD_WEBHOOK_SECRET || this.config.get<string>('YCLOUD_WEBHOOK_SECRET') || '').trim();
    if (fixed) return [fixed];
    if (!refresh && this.hookSecrets && Date.now() - this.hookSecrets.at < 3_600_000) return this.hookSecrets.list;
    const res = await axios.get(`${this.BASE}/webhookEndpoints`, { headers: this.headers(), params: { limit: 100 }, timeout: 10_000 });
    const list = ((res.data?.items ?? []) as any[]).map(e => String(e?.secret ?? '')).filter(Boolean);
    this.hookSecrets = { list, at: Date.now() };
    return list;
  }

  /**
   * ¿Viene de verdad de YCloud? La cabecera `YCloud-Signature` es `t=<segundos>,s=<hex>` y la firma es
   * HMAC-SHA256 de «<t>.<cuerpo tal cual llegó>» con el secreto del punto de aviso.
   * Sin secreto con el que comprobar no se acepta nada: YCloud reintenta durante horas, así que no se pierde.
   */
  async verifyWebhook(rawBody: Buffer | undefined, header: string | undefined): Promise<boolean> {
    if (!Buffer.isBuffer(rawBody) || !header) return false;
    const parts = String(header).split(',').map(x => x.trim());
    const t = parts.find(x => x.startsWith('t='))?.slice(2) ?? '';
    const sigs = parts.filter(x => x.startsWith('s=')).map(x => x.slice(2).toLowerCase()).filter(x => /^[a-f0-9]{64}$/.test(x));
    if (!/^\d{1,12}$/.test(t) || !sigs.length) return false;
    const signed = Buffer.concat([Buffer.from(`${t}.`), rawBody]);
    const matches = (secrets: string[]) => secrets.some(secret => {
      const expected = Buffer.from(createHmac('sha256', secret).update(signed).digest('hex'));
      return sigs.some(sig => { const got = Buffer.from(sig); return got.length === expected.length && timingSafeEqual(got, expected); });
    });
    try {
      if (matches(await this.webhookSecrets())) return true;
      // Puede que el secreto se haya cambiado en YCloud: se vuelve a pedir una vez (como mucho cada minuto).
      if (this.hookSecrets && Date.now() - this.hookSecrets.at > 60_000) return matches(await this.webhookSecrets(true));
      return false;
    } catch (err: any) {
      this.logger.error(`No se ha podido comprobar la firma del aviso de YCloud: ${err.message}`);
      return false;
    }
  }

  /** ¿Es una dirección de YCloud? Solo a esas se les envía la clave de la API. */
  static isYCloudUrl(url: string): boolean {
    try { const u = new URL(url); return u.protocol === 'https:' && (u.hostname === 'ycloud.com' || u.hostname.endsWith('.ycloud.com')); }
    catch { return false; }
  }

  /** Descarga un medio recibido (mensaje entrante) desde YCloud. */
  async downloadMedia(mediaId: string) {
    const res = await axios.get(`${this.BASE}/whatsapp/media/${mediaId}`, {
      headers: this.headers(), responseType: 'arraybuffer',
    });
    return {
      buffer: res.data as Buffer,
      contentType: res.headers['content-type'] as string | undefined,
    };
  }

  /* ── Templates ──────────────────────────────────────────── */
  async listTemplates() {
    // YCloud pagina de 10 en 10 por defecto: se recorren todas las páginas (máx. 100 por página).
    const all: any[] = [];
    for (let page = 1; page <= 10; page++) {
      const res = await axios.get(`${this.BASE}/whatsapp/templates`, { headers: this.headers(), params: { page, limit: 100 } });
      const items = res.data?.items ?? [];
      all.push(...items);
      if (items.length < 100) break;
    }
    return all;
  }

  async listApprovedTemplates() {
    const items = await this.listTemplates();
    return (items as any[]).filter(t => t.status === 'APPROVED');
  }

  async createTemplate(dto: { name: string; category: string; language?: string; components: any[] }) {
    const wabaId = process.env.YCLOUD_WABA_ID || this.config.get<string>('YCLOUD_WABA_ID', '');
    const res = await axios.post(`${this.BASE}/whatsapp/templates`, {
      wabaId, name: dto.name, category: dto.category,
      language: dto.language ?? 'es_ES', components: dto.components,
    }, { headers: this.headers() });
    return res.data;
  }

  async deleteTemplate(name: string) {
    const wabaId = process.env.YCLOUD_WABA_ID || this.config.get<string>('YCLOUD_WABA_ID', '');
    await axios.delete(`${this.BASE}/whatsapp/templates/${wabaId}/${name}`, { headers: this.headers() });
    return { ok: true };
  }
}
