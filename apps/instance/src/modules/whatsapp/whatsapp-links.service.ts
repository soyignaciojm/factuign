import { Injectable, Inject, Logger, BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';

export interface WhatsappLink {
  slug: string;        // parte final de la URL: /wa/<slug>
  label: string;       // nombre del origen: «LinkedIn»
  message: string;     // primera línea fija del mensaje; identifica el origen
  clicks: number;      // veces que se ha pulsado «Abrir WhatsApp»
  views: number;       // veces que se ha abierto la página
  created_at: string;
}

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
    return this.read().map(l => ({ ...l, url: `${this.baseUrl()}/wa/${l.slug}` }));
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
    links.push({ slug, label, message, clicks: 0, views: 0, created_at: new Date().toISOString() });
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

  /** Origen de una conversación: se busca en sus primeros mensajes entrantes. */
  async originOfConversation(conversationId: string): Promise<WhatsappLink | undefined> {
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
