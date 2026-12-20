import { Injectable, Inject, Logger, BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { loadBusiness } from '../../common/business-profile';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';

export interface WhatsappLink {
  slug: string;        // parte final de la URL: /wa/<slug>
  label: string;       // nombre del origen: «LinkedIn»
  message: string;     // primera línea fija del mensaje; identifica el origen
  clicks: number;      // veces que se ha pulsado «Abrir WhatsApp»
  views: number;       // veces que se ha abierto la página
  wrote?: number;      // veces que, tras pulsar, la persona llegó a escribir por WhatsApp
  created_at: string;
  code?: number;       // número corto del enlace; viaja oculto en el mensaje para identificar el origen
}

/** Origen de una conversación: el enlace por el que entró y, si los había, sus parámetros UTM. */
export interface LinkOrigin { slug: string; label: string; utm_source?: string; utm_medium?: string; utm_campaign?: string; utm_content?: string; privacy_at?: string; via: 'marker' | 'click' | 'text'; }

interface PendingClick { slug: string; text: string; at: number; utm: Record<string, string>; }

const DEFAULTS: Array<Pick<WhatsappLink, 'slug' | 'label' | 'message'>> = [
  { slug: 'linkedin',  label: 'LinkedIn',  message: 'Hola, te escribo desde LinkedIn.' },
  { slug: 'instagram', label: 'Instagram', message: 'Hola, te escribo desde Instagram.' },
  { slug: 'youtube',   label: 'YouTube',   message: 'Hola, te escribo desde YouTube.' },
];

/**
 * Enlaces públicos «escríbeme por WhatsApp» con origen (LinkedIn, Instagram…).
 * Se guardan en un fichero junto al .env (igual que pdf-template.html): la instancia es de un solo negocio.
 */
@Injectable()
export class WhatsappLinksService {
  private readonly logger = new Logger(WhatsappLinksService.name);
  private readonly file = join(process.cwd(), 'whatsapp-links.json');

  constructor(
    private readonly config: ConfigService,
    @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient,
  ) {}

  private read(): WhatsappLink[] {
    if (!existsSync(this.file)) {
      const now = new Date().toISOString();
      const seeded = DEFAULTS.map(d => ({ ...d, clicks: 0, views: 0, created_at: now }));
      this.write(seeded);
      return seeded;
    }
    try { return JSON.parse(readFileSync(this.file, 'utf8')) as WhatsappLink[]; }
    catch (e: any) { this.logger.error(`whatsapp-links.json ilegible: ${e.message}`); return []; }
  }

  private write(links: WhatsappLink[]) { writeFileSync(this.file, JSON.stringify(links, null, 2)); }

  /** Política de privacidad del negocio («» si no la ha puesto). */
  async privacyUrl(): Promise<string> { return (await loadBusiness(this.sb)).privacy_url; }

  /** El enlace con ese nombre; si no existe, lo crea (el botón de los correos de Prospección usa «correo»). */
  ensure(slug: string, label: string): WhatsappLink {
    const found = this.find(slug);
    if (found) return found;
    const link: WhatsappLink = { slug, label, message: '', clicks: 0, views: 0, created_at: new Date().toISOString() };
    this.write(this.withCodes([...this.read(), link]));
    return link;
  }

  /* ── Identificación del origen sin texto visible ─────────────
   * WhatsApp solo transmite el texto del mensaje, así que el origen viaja de dos formas a la vez:
   *  1. una marca de caracteres invisibles al final del texto (el número corto del enlace), y
   *  2. el clic queda apuntado en el servidor (con su UTM) y se casa con el mensaje que llega después.
   * El cliente solo ve lo que él ha escrito. */
  private static readonly M_EDGE = '\u2063';   // separador invisible: abre y cierra la marca
  private static readonly M_ZERO = '\u200B';   // bit 0
  private static readonly M_ONE = '\u200C';    // bit 1
  private static readonly MARK_RE = /\u2063([\u200B\u200C]{10})\u2063/;
  private readonly pending: PendingClick[] = [];

  /** Asigna un número corto a los enlaces que aún no lo tengan (los creados antes de este cambio). */
  private withCodes(links: WhatsappLink[]): WhatsappLink[] {
    let max = links.reduce((m, l) => Math.max(m, l.code ?? 0), 0);
    let changed = false;
    for (const l of links) if (!l.code) { l.code = ++max; changed = true; }
    if (changed) this.write(links);
    return links;
  }

  /** Marca invisible que identifica el enlace. */
  marker(link: WhatsappLink): string {
    const code = (this.withCodes(this.read()).find(l => l.slug === link.slug)?.code ?? 0) & 1023;
    const bits = code.toString(2).padStart(10, '0').split('').map(b => (b === '1' ? WhatsappLinksService.M_ONE : WhatsappLinksService.M_ZERO)).join('');
    return `${WhatsappLinksService.M_EDGE}${bits}${WhatsappLinksService.M_EDGE}`;
  }

  /** Quita del texto cualquier marca o carácter invisible, para guardarlo y mostrarlo limpio. */
  static clean(text: string): string {
    return String(text ?? '').replace(/[\u200B\u200C\u2063]/g, '').trim();
  }

  /** Apunta un clic en «Abrir WhatsApp» para poder casarlo con el mensaje que llegue a continuación. */
  registerClick(slug: string, text: string, utm: Record<string, string>) {
    const now = Date.now();
    while (this.pending.length && now - this.pending[0].at > 2 * 3600 * 1000) this.pending.shift();
    this.pending.push({ slug, text: WhatsappLinksService.norm(text), at: now, utm });
    if (this.pending.length > 500) this.pending.shift();
  }

  /**
   * Origen de un mensaje entrante. Orden: marca invisible → clic reciente con el mismo texto →
   * (solo si es el primer mensaje de un número nuevo) único clic de los últimos 10 min → texto fijo antiguo.
   */
  /**
   * Origen del mensaje que acaba de llegar. Si se reconoce el enlace, además se apunta que esa persona
   * «escribió» (así se sabe cuántos pulsaron el botón y luego no mandaron nada).
   */
  resolveOrigin(rawText: string, isNewConversation: boolean): LinkOrigin | undefined {
    const origin = this.matchOrigin(rawText, isNewConversation);
    if (origin) {
      const links = this.read();
      const link = links.find(l => l.slug === origin.slug);
      if (link) { link.wrote = (link.wrote ?? 0) + 1; this.write(links); }
    }
    return origin;
  }

  private matchOrigin(rawText: string, isNewConversation: boolean): LinkOrigin | undefined {
    const links = this.withCodes(this.read());
    const now = Date.now();
    const take = (i: number, via: LinkOrigin['via']): LinkOrigin | undefined => {
      const click = this.pending.splice(i, 1)[0];
      const link = links.find(l => l.slug === click.slug);
      return link ? { slug: link.slug, label: link.label, ...click.utm, via } : undefined;
    };

    const m = WhatsappLinksService.MARK_RE.exec(String(rawText ?? ''));
    if (m) {
      const code = parseInt(m[1].split('').map(c => (c === WhatsappLinksService.M_ONE ? '1' : '0')).join(''), 2);
      const link = links.find(l => l.code === code);
      if (link) {
        // Si además está el clic apuntado, se recuperan sus UTM.
        const i = this.pending.findIndex(p => p.slug === link.slug && now - p.at < 2 * 3600 * 1000);
        const utm = i >= 0 ? this.pending.splice(i, 1)[0].utm : {};
        return { slug: link.slug, label: link.label, ...utm, via: 'marker' };
      }
    }

    const n = WhatsappLinksService.norm(WhatsappLinksService.clean(rawText));
    if (n) {
      const i = this.pending.findIndex(p => p.text && p.text === n && now - p.at < 3600 * 1000);
      if (i >= 0) return take(i, 'click');
    }
    if (isNewConversation) {
      const recent = this.pending.map((p, i) => ({ p, i })).filter(x => now - x.p.at < 10 * 60000);
      if (recent.length === 1) return take(recent[0].i, 'click');
    }

    const legacy = this.detect(rawText);
    return legacy ? { slug: legacy.slug, label: legacy.label, via: 'text' } : undefined;
  }

  private static norm(v: string): string {
    return String(v ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  private slugify(v: string): string {
    return WhatsappLinksService.norm(v).replace(/ /g, '-').slice(0, 40);
  }

  get number(): string {
    return (process.env.YCLOUD_PHONE_NUMBER_ID || this.config.get<string>('YCLOUD_PHONE_NUMBER_ID') || '').replace(/\D/g, '');
  }

  private baseUrl(): string {
    return (process.env.APP_URL || this.config.get<string>('APP_URL') || '').replace(/\/$/, '');
  }

  list() {
    // «No escribieron» = pulsaron «Abrir WhatsApp» y no llegó ningún mensaje suyo.
    return this.read().map(l => ({ ...l, wrote: l.wrote ?? 0, not_wrote: Math.max(0, (l.clicks ?? 0) - (l.wrote ?? 0)), url: `${this.baseUrl()}/wa/${l.slug}` }));
  }

  find(slug: string): WhatsappLink | undefined {
    return this.read().find(l => l.slug === String(slug ?? '').toLowerCase());
  }

  create(dto: { label?: string; slug?: string; message?: string }) {
    const label = String(dto.label ?? '').trim().slice(0, 40);
    if (!label) throw new BadRequestException('Pon un nombre para el origen (por ejemplo «TikTok»).');
    const slug = this.slugify(dto.slug || label);
    if (!slug) throw new BadRequestException('El nombre no sirve para formar una dirección.');
    const links = this.read();
    if (links.some(l => l.slug === slug)) throw new BadRequestException(`Ya existe un enlace «${slug}».`);
    const message = String(dto.message ?? '').trim().slice(0, 200) || `Hola, te escribo desde ${label}.`;
    this.assertUniqueMessage(links, message);
    links.push({ slug, label, message, clicks: 0, views: 0, created_at: new Date().toISOString(), code: links.reduce((m, l) => Math.max(m, l.code ?? 0), 0) + 1 });
    this.write(links);
    return this.list().find(l => l.slug === slug);
  }

  update(slug: string, dto: { label?: string; message?: string }) {
    const links = this.read();
    const link = links.find(l => l.slug === slug);
    if (!link) throw new NotFoundException('Enlace no encontrado');
    if (dto.label !== undefined) {
      const label = String(dto.label).trim().slice(0, 40);
      if (!label) throw new BadRequestException('El nombre no puede quedar vacío.');
      link.label = label;
    }
    if (dto.message !== undefined) {
      const message = String(dto.message).trim().slice(0, 200);
      if (!message) throw new BadRequestException('El mensaje no puede quedar vacío: es lo que identifica el origen.');
      this.assertUniqueMessage(links.filter(l => l.slug !== slug), message);
      link.message = message;
    }
    this.write(links);
    return this.list().find(l => l.slug === slug);
  }

  remove(slug: string) {
    const links = this.read();
    if (!links.some(l => l.slug === slug)) throw new NotFoundException('Enlace no encontrado');
    this.write(links.filter(l => l.slug !== slug));
    return { ok: true };
  }

  /** Dos enlaces con el mismo texto no se podrían distinguir al recibir el mensaje. */
  private assertUniqueMessage(others: WhatsappLink[], message: string) {
    const n = WhatsappLinksService.norm(message);
    if (others.some(l => { const o = WhatsappLinksService.norm(l.message); return o.includes(n) || n.includes(o); })) {
      throw new BadRequestException('Otro enlace usa un mensaje igual o contenido en este: no se podría saber de cuál viene.');
    }
  }

  bump(slug: string, field: 'clicks' | 'views') {
    try {
      const links = this.read();
      const link = links.find(l => l.slug === slug);
      if (!link) return;
      link[field] = (link[field] ?? 0) + 1;
      this.write(links);
    } catch (e: any) { this.logger.warn(`no se pudo contar ${field}: ${e.message}`); }
  }

  /** Origen de un texto entrante: el enlace cuyo mensaje fijo aparece en él. */
  detect(text: string): WhatsappLink | undefined {
    const n = WhatsappLinksService.norm(text);
    if (!n) return undefined;
    return this.read()
      .filter(l => n.includes(WhatsappLinksService.norm(l.message)))
      .sort((a, b) => b.message.length - a.message.length)[0];
  }

  /** Origen de una conversación: el guardado al entrar; si no lo hay (conversaciones antiguas), se busca el texto fijo en sus primeros mensajes. */
  async originOfConversation(conversationId: string): Promise<{ slug: string; label: string } | undefined> {
    const { data: conv } = await this.sb.from('whatsapp_conversations').select('contact_data').eq('id', conversationId).maybeSingle();
    const saved = (conv as any)?.contact_data?.origin;
    if (saved?.label) return { slug: saved.slug, label: saved.label };
    const { data } = await this.sb.from('whatsapp_messages').select('content')
      .eq('conversation_id', conversationId).eq('direction', 'inbound')
      .order('created_at', { ascending: true }).limit(30);
    for (const m of data ?? []) {
      const hit = this.detect((m as any).content ?? '');
      if (hit) return hit;
    }
    return undefined;
  }

  async branding(): Promise<{ name: string; logo: string | null; color: string }> {
    const { data } = await this.sb.from('tenants').select('name, logo_url, primary_color').limit(1).maybeSingle();
    return { name: (data as any)?.name ?? '', logo: (data as any)?.logo_url ?? null, color: (data as any)?.primary_color ?? '#25D366' };
  }
}
