import { Injectable, Logger, BadRequestException, ForbiddenException, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { WhatsappInboxService } from './whatsapp-inbox.service';

export interface WebchatConfig {
  enabled: boolean;
  title: string;            // nombre que encabeza el chat
  subtitle: string;         // línea pequeña bajo el nombre
  welcome: string;          // primer mensaje que ve el visitante
  placeholder: string;
  position: 'right' | 'left';  // esquina de la pantalla donde se coloca
  show_active: boolean;        // punto verde y «Activo ahora» en la cabecera
  color: string;               // color del chat (#rrggbb); vacío = el color de la marca
  style: 'solid' | 'glass';    // aspecto: liso o cristal translúcido
  allowed_origins: string[]; // dominios donde se puede usar; vacío = cualquiera
}

const FILE = join(process.cwd(), 'webchat.json');
const DEFAULTS: WebchatConfig = {
  enabled: false,
  title: 'Atención al cliente',
  subtitle: '',
  welcome: 'Hola 👋 ¿En qué te puedo ayudar?',
  placeholder: 'Escribe tu mensaje…',
  position: 'right',
  show_active: true,
  color: '',
  style: 'solid',
  allowed_origins: [],
};

/** Prefijo que identifica en la bandeja a una conversación del chat de la web (va en la columna `phone`). */
export const WEB_PREFIX = 'web:';
export const isWebConversation = (phone: unknown): boolean => String(phone ?? '').startsWith(WEB_PREFIX);

/**
 * Chat de la web: el mismo agente y la misma bandeja que WhatsApp, por otro canal.
 * El visitante se identifica con un id aleatorio firmado; sus mensajes se guardan en las mismas tablas.
 */
@Injectable()
export class WebchatService {
  private readonly logger = new Logger(WebchatService.name);
  /** Límite de uso por visitante y por IP (en memoria: basta para frenar abusos). */
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly config: ConfigService,
    @Inject(forwardRef(() => WhatsappInboxService)) private readonly inbox: WhatsappInboxService,
  ) {}

  getConfig(): WebchatConfig {
    try {
      if (existsSync(FILE)) return { ...DEFAULTS, ...JSON.parse(readFileSync(FILE, 'utf8')) };
    } catch (e: any) { this.logger.warn(`webchat.json ilegible: ${e.message}`); }
    return { ...DEFAULTS };
  }

  saveConfig(body: Partial<WebchatConfig>): WebchatConfig {
    const cur = this.getConfig();
    const txt = (v: unknown, max: number, fallback: string) => (typeof v === 'string' ? v.trim().slice(0, max) : fallback);
    const origins = Array.isArray(body.allowed_origins) ? body.allowed_origins : cur.allowed_origins;
    const next: WebchatConfig = {
      enabled: typeof body.enabled === 'boolean' ? body.enabled : cur.enabled,
      title: txt(body.title, 60, cur.title) || DEFAULTS.title,
      subtitle: txt(body.subtitle, 80, cur.subtitle),
      welcome: txt(body.welcome, 300, cur.welcome),
      placeholder: txt(body.placeholder, 60, cur.placeholder) || DEFAULTS.placeholder,
      position: body.position === 'left' || body.position === 'right' ? body.position : cur.position,
      show_active: typeof body.show_active === 'boolean' ? body.show_active : cur.show_active,
      color: typeof body.color === 'string' ? (/^#[0-9a-f]{6}$/i.test(body.color.trim()) ? body.color.trim().toLowerCase() : '') : cur.color,
      style: body.style === 'glass' || body.style === 'solid' ? body.style : cur.style,
      // Se guarda solo el dominio: «https://www.midominio.com/contacto» → «www.midominio.com»
      allowed_origins: [...new Set(origins.map(o => String(o ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(o => /^[a-z0-9.-]+(:\d+)?$/.test(o)))].slice(0, 20),
    };
    writeFileSync(FILE, JSON.stringify(next, null, 2));
    return next;
  }

  /** ¿Se puede usar el chat desde esta página? (dominio exacto o subdominio de uno permitido) */
  originAllowed(origin: string | undefined): boolean {
    const cfg = this.getConfig();
    if (!cfg.enabled) return false;
    if (!cfg.allowed_origins.length) return true;
    const host = String(origin ?? '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!host) return false;
    return cfg.allowed_origins.some(o => host === o || host.endsWith(`.${o}`) || host.replace(/^www\./, '') === o.replace(/^www\./, ''));
  }

  private secret(): string {
    return process.env.SUPABASE_SERVICE_KEY || this.config.get<string>('SUPABASE_SERVICE_KEY') || 'webchat';
  }
  private sign(visitor: string): string {
    return createHmac('sha256', this.secret()).update(`webchat:${visitor}`).digest('hex').slice(0, 32);
  }
  private check(visitor: string, token: string): void {
    const good = Buffer.from(/^[a-f0-9]{24}$/.test(visitor ?? '') ? this.sign(visitor) : ''), given = Buffer.from(String(token ?? ''));
    if (!good.length || good.length !== given.length || !timingSafeEqual(good, given)) throw new ForbiddenException('Sesión no válida');
  }

  private limit(key: string, max: number, windowMs: number): void {
    const now = Date.now();
    const list = (this.hits.get(key) ?? []).filter(t => now - t < windowMs);
    if (list.length >= max) throw new BadRequestException('Has enviado muchos mensajes seguidos. Espera un momento y vuelve a intentarlo.');
    list.push(now); this.hits.set(key, list);
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (!v.some(t => now - t < 3600000)) this.hits.delete(k);
  }

  /** Abre una sesión nueva para un visitante. */
  newSession(ip: string): { visitor: string; token: string } {
    this.limit(`s:${ip}`, 20, 3600000);
    const visitor = randomBytes(12).toString('hex');
    return { visitor, token: this.sign(visitor) };
  }

  /** Mensaje del visitante: se guarda en la bandeja y contesta el agente. */
  async send(visitor: string, token: string, text: string, ip: string, page: string) {
    this.check(visitor, token);
    const clean = String(text ?? '').replace(/\s+\n/g, '\n').trim().slice(0, 1500);
    if (!clean) throw new BadRequestException('Mensaje vacío');
    this.limit(`m:${visitor}`, 20, 10 * 60000);
    this.limit(`i:${ip}`, 60, 10 * 60000);
    await this.inbox.handleWebIncoming(`${WEB_PREFIX}${visitor}`, clean, { page: String(page ?? '').slice(0, 300) });
    return { ok: true };
  }

  /** Mensajes de la conversación del visitante (los suyos y las respuestas). */
  async messages(visitor: string, token: string, after?: string) {
    this.check(visitor, token);
    return this.inbox.webMessages(`${WEB_PREFIX}${visitor}`, after);
  }
}
