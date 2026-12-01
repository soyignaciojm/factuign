import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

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
