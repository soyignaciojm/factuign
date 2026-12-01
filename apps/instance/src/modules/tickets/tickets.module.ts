import { Module, Injectable, Inject, Controller, Get, Post, Put, Body, Param, Query, Logger, BadRequestException, NotFoundException, HttpException } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { randomBytes } from 'crypto';
import { SUPABASE_ADMIN, SupabaseAdminProvider } from '../../config/supabase.provider';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import type { AuthUser } from '../auth/types';
import { NotificationsService } from '../notifications/notifications.service';

const MISSING = 'Los tickets todavía no están disponibles: falta ejecutar en Supabase la migración 033_tickets.sql.';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export interface TicketMessage { id: string; from: 'client' | 'team'; author: string; text: string; at: string; }

/**
 * Tickets de soporte asociados a un cliente. El cliente los abre y contesta desde su portal (su id es la llave,
 * como en el resto del portal); el negocio los ve en la ficha del cliente y en el Dashboard.
 * Estados: `open` = espera respuesta del negocio · `answered` = espera al cliente · `closed`.
 */
@Injectable()
export class TicketsService {
  private readonly logger = new Logger(TicketsService.name);
  private ready: boolean | null = null;
  /** Freno para el portal público: mensajes por cliente en los últimos 10 minutos. */
  private readonly recent = new Map<string, number[]>();

  constructor(@Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient, private readonly notifications: NotificationsService) {}

  async isReady(): Promise<boolean> {
    if (this.ready) return true;
    const { error } = await this.sb.from('tickets').select('id').limit(1);
    this.ready = !error;
    return this.ready;
  }

  private text(v: unknown, max: number): string { return String(v ?? '').replace(/\u0000/g, '').trim().slice(0, max); }
  private message(from: 'client' | 'team', author: string, text: string): TicketMessage {
    return { id: randomBytes(6).toString('hex'), from, author: this.text(author, 120), text, at: new Date().toISOString() };
  }
  private throttle(clientId: string) {
    const now = Date.now();
    const list = (this.recent.get(clientId) ?? []).filter(t => now - t < 600000);
    if (list.length >= 8) throw new HttpException('Has enviado muchos mensajes seguidos. Espera unos minutos y vuelve a intentarlo.', 429);
    list.push(now); this.recent.set(clientId, list);
  }

  private appUrl(): string { return String(process.env.APP_URL ?? '').replace(/\/$/, ''); }

  /** Correo al negocio (mensaje del cliente) o al cliente (respuesta del negocio). Nunca frena la operación. */
  private async notify(ticket: any, msg: TicketMessage) {
    try {
      const { data: tenant } = await this.sb.from('tenants').select('name, email, primary_color').eq('id', ticket.tenant_id).maybeSingle();
      const { data: client } = await this.sb.from('clients').select('name, email').eq('id', ticket.client_id).maybeSingle();
      const toTeam = msg.from === 'client';
      const to = toTeam ? (process.env.LEAD_NOTIFY_EMAIL || (tenant as any)?.email) : (client as any)?.email;
      if (!to) return;
      await this.notifications.sendTicketEmail({
        to, toTeam, number: ticket.number, subject: ticket.subject, text: msg.text,
        clientName: (client as any)?.name ?? '', companyName: (tenant as any)?.name ?? '', primaryColor: (tenant as any)?.primary_color,
        link: toTeam ? `${this.appUrl()}/clients/${ticket.client_id}?ticket=${ticket.id}` : `${this.appUrl()}/portal/c/${ticket.client_id}?s=tickets`,
      });
    } catch (err: any) { this.logger.warn(`aviso de ticket: ${err.message}`); }
  }

  /* ── Negocio ─────────────────────────────────────────────── */
  async list(tenantId: string, q: { client_id?: string; status?: string }) {
    if (!(await this.isReady())) return [];
    let r = this.sb.from('tickets').select('*, client:clients(id, name), project:projects(id, name)').eq('tenant_id', tenantId);
    if (q.client_id) r = r.eq('client_id', q.client_id);
    if (q.status && ['open', 'answered', 'closed'].includes(q.status)) r = r.eq('status', q.status);
    const { data, error } = await r.order('updated_at', { ascending: false }).limit(200);
    if (error) throw new BadRequestException(error.message);
    return data ?? [];
  }

  private async one(tenantId: string, id: string) {
    const { data } = await this.sb.from('tickets').select('*').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
    if (!data) throw new NotFoundException('Ticket no encontrado');
    return data as any;
  }

  async createByTeam(user: AuthUser, body: any) {
    if (!(await this.isReady())) throw new BadRequestException(MISSING);
    const subject = this.text(body?.subject, 200), text = this.text(body?.message, 4000);
    if (!subject || !text) throw new BadRequestException('Escribe el asunto y el mensaje.');
    const { data: client } = await this.sb.from('clients').select('id').eq('id', String(body?.client_id ?? '')).eq('tenant_id', user.tenantId).maybeSingle();
    if (!client) throw new BadRequestException('Cliente no encontrado.');
    const msg = this.message('team', (user as any).email ?? 'Equipo', text);
    const { data, error } = await this.sb.from('tickets').insert({ tenant_id: user.tenantId, client_id: (client as any).id, project_id: UUID.test(String(body?.project_id ?? '')) ? body.project_id : null, subject, status: 'answered', messages: [msg] }).select().single();
    if (error) throw new BadRequestException(error.message);
    this.notify(data, msg);
    return data;
  }

  async replyByTeam(user: AuthUser, id: string, body: any) {
    const t = await this.one(user.tenantId, id);
    const text = this.text(body?.message, 4000);
    if (!text) throw new BadRequestException('Escribe la respuesta.');
    const msg = this.message('team', (user as any).email ?? 'Equipo', text);
    const close = body?.close === true;
    const { data, error } = await this.sb.from('tickets').update({ messages: [...(t.messages ?? []), msg], status: close ? 'closed' : 'answered', closed_at: close ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq('id', id).select().single();
    if (error) throw new BadRequestException(error.message);
    this.notify(data, msg);
    return data;
  }

  async setStatus(tenantId: string, id: string, status: string) {
    if (!['open', 'answered', 'closed'].includes(status)) throw new BadRequestException('Estado no válido.');
    await this.one(tenantId, id);
    const { data, error } = await this.sb.from('tickets').update({ status, closed_at: status === 'closed' ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq('id', id).select().single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  /** Avisos para el Dashboard: tickets que esperan respuesta del negocio. */
  async pending(tenantId: string) {
    if (!(await this.isReady())) return { ready: false, open: [], waiting_client: 0 };
    const { data } = await this.sb.from('tickets').select('id, number, subject, status, messages, updated_at, client_id, client:clients(id, name)').eq('tenant_id', tenantId).in('status', ['open', 'answered']).order('updated_at', { ascending: true }).limit(100);
    const rows = (data ?? []) as any[];
    return {
      ready: true,
      open: rows.filter(r => r.status === 'open').map(r => { const last = (r.messages ?? []).slice(-1)[0]; return { id: r.id, number: r.number, subject: r.subject, client_id: r.client_id, client: r.client?.name ?? '', last: String(last?.text ?? '').slice(0, 200), at: last?.at ?? r.updated_at }; }),
      waiting_client: rows.filter(r => r.status === 'answered').length,
    };
  }

  /* ── Portal del cliente (público: el id del cliente es la llave) ── */
  private async portalClient(clientId: string) {
    if (!UUID.test(clientId)) throw new NotFoundException('Cliente no encontrado');
    const { data } = await this.sb.from('clients').select('id, name, tenant_id').eq('id', clientId).maybeSingle();
    if (!data) throw new NotFoundException('Cliente no encontrado');
    return data as any;
  }
  /** Lo que ve el cliente: sin datos internos (ni el correo de quien responde). */
  private forPortal(t: any) {
    return { id: t.id, number: t.number, subject: t.subject, status: t.status, created_at: t.created_at, updated_at: t.updated_at, project_id: t.project_id,
      messages: ((t.messages ?? []) as TicketMessage[]).map(m => ({ id: m.id, from: m.from, text: m.text, at: m.at })) };
  }

  async portalList(clientId: string) {
    if (!(await this.isReady())) return { ready: false, tickets: [] };
    const c = await this.portalClient(clientId);
    const { data } = await this.sb.from('tickets').select('*').eq('client_id', c.id).order('updated_at', { ascending: false }).limit(100);
    return { ready: true, tickets: ((data ?? []) as any[]).map(t => this.forPortal(t)) };
  }

  async portalCreate(clientId: string, body: any) {
    if (!(await this.isReady())) throw new BadRequestException('El soporte no está disponible en este momento.');
    const c = await this.portalClient(clientId);
    const subject = this.text(body?.subject, 200), text = this.text(body?.message, 4000);
    if (!subject || !text) throw new BadRequestException('Escribe el asunto y el mensaje.');
    this.throttle(c.id);
    let projectId: string | null = null;
    if (UUID.test(String(body?.project_id ?? ''))) {
      const { data: p } = await this.sb.from('projects').select('id').eq('id', body.project_id).eq('client_id', c.id).maybeSingle();
      projectId = (p as any)?.id ?? null;
    }
    const msg = this.message('client', c.name, text);
    const { data, error } = await this.sb.from('tickets').insert({ tenant_id: c.tenant_id, client_id: c.id, project_id: projectId, subject, status: 'open', messages: [msg] }).select().single();
    if (error) throw new BadRequestException('No se ha podido crear el ticket.');
    this.notify(data, msg);
    return this.forPortal(data);
  }

  async portalReply(clientId: string, id: string, body: any) {
    if (!(await this.isReady())) throw new BadRequestException('El soporte no está disponible en este momento.');
    const c = await this.portalClient(clientId);
    if (!UUID.test(id)) throw new NotFoundException('Ticket no encontrado');
    const { data: t } = await this.sb.from('tickets').select('*').eq('id', id).eq('client_id', c.id).maybeSingle();
    if (!t) throw new NotFoundException('Ticket no encontrado');
    const text = this.text(body?.message, 4000);
    if (!text) throw new BadRequestException('Escribe el mensaje.');
    this.throttle(c.id);
    const msg = this.message('client', c.name, text);
    // Si estaba cerrado, contestar lo vuelve a abrir.
    const { data, error } = await this.sb.from('tickets').update({ messages: [...((t as any).messages ?? []), msg], status: 'open', closed_at: null, updated_at: new Date().toISOString() }).eq('id', id).select().single();
    if (error) throw new BadRequestException('No se ha podido enviar el mensaje.');
    this.notify(data, msg);
    return this.forPortal(data);
  }

  /** Proyectos del cliente para su portal: progreso y estado de cada apartado, sin importes. */
  async portalProjects(clientId: string) {
    const c = await this.portalClient(clientId);
    const { data } = await this.sb.from('projects').select('*').eq('client_id', c.id).order('created_at', { ascending: false });
    const projects = ((data ?? []) as any[]).filter(p => p.kind !== 'training' && p.status !== 'cancelled').map(p => {
      const sections = (Array.isArray(p.sections) ? p.sections : []).filter((s: any) => s?.status !== 'cancelled')
        .map((s: any) => ({ name: String(s?.name ?? ''), status: ['pending', 'in_progress', 'completed'].includes(s?.status) ? s.status : 'pending', due_date: s?.due_date ?? null }));
      const done = sections.filter((s: any) => s.status === 'completed').length;
      return { id: p.id, name: p.name, status: p.status, start_date: p.start_date ?? null, end_date: p.end_date ?? null,
        progress: sections.length ? Math.round((done / sections.length) * 100) : (p.status === 'completed' ? 100 : 0), done, total: sections.length,
        in_progress: sections.filter((s: any) => s.status === 'in_progress').length, sections };
    });
    return { projects };
  }
}

@Controller('tickets')
export class TicketsController {
  constructor(private readonly svc: TicketsService) {}
  @Get('pending')   pending(@CurrentUser() u: AuthUser) { return this.svc.pending(u.tenantId); }
  @Get()            async list(@CurrentUser() u: AuthUser, @Query() q: any) { return { ready: await this.svc.isReady(), tickets: await this.svc.list(u.tenantId, q ?? {}) }; }
  @Post()           create(@CurrentUser() u: AuthUser, @Body() body: any) { return this.svc.createByTeam(u, body); }
  @Post(':id/reply') reply(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.svc.replyByTeam(u, id, body); }
  @Put(':id')       status(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.svc.setStatus(u.tenantId, id, String(body?.status ?? '')); }
}

/** Rutas del portal del cliente: sin sesión, con el id del cliente como llave (igual que sus facturas). */
@Controller('portal/c/:clientId')
export class TicketsPortalController {
  constructor(private readonly svc: TicketsService) {}
  @Get('projects') @Public()            projects(@Param('clientId') c: string) { return this.svc.portalProjects(c); }
  @Get('tickets') @Public()             list(@Param('clientId') c: string) { return this.svc.portalList(c); }
  @Post('tickets') @Public()            create(@Param('clientId') c: string, @Body() body: any) { return this.svc.portalCreate(c, body); }
  @Post('tickets/:id/reply') @Public()  reply(@Param('clientId') c: string, @Param('id') id: string, @Body() body: any) { return this.svc.portalReply(c, id, body); }
}

@Module({ controllers: [TicketsController, TicketsPortalController], providers: [TicketsService, SupabaseAdminProvider], exports: [TicketsService] })
export class TicketsModule {}
