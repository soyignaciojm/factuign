import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { LicenseService } from '../license/license.service';
import { Cron } from '@nestjs/schedule';
import { NotificationsService } from '../notifications/notifications.service';
import { SupabaseService } from '../../common/supabase.service';
import { CreateProjectDto, UpdateProjectDto } from './dto/project.dto';
import { randomUUID as uuid } from 'crypto';
import { clientTrainingHistory, studentIds, trainingStart } from './training-history';
import { SystemeMcpService } from '../systeme/systeme-mcp.service';

@Injectable()
export class ProjectsService {
  private readonly logger = new Logger(ProjectsService.name);

  constructor(private sb: SupabaseService, private notifications: NotificationsService, private systeme: SystemeMcpService) {}

  async list(tenantId: string, q: any) {
    const byKind = ['client', 'training'].includes(q.kind) && (await this.hasKindColumns()) ? q.kind : null;
    return this.sb.paginate(
      'projects', tenantId,
      { ...q, searchFields: ['name'] },
      '*, client:clients(id,name,email,phone_whatsapp)',
      // Proyectos de un cliente concreto (ficha del cliente).
      (query: any) => {
        let r = typeof q.client_id === 'string' && q.client_id ? query.eq('client_id', q.client_id) : query;
        if (byKind) r = r.eq('kind', byKind);
        return r;
      },
    );
  }
  get(tenantId: string, id: string) {
    return this.sb.findOne('projects', id, tenantId, '*, client:clients(*)');
  }
  /** Las columnas start_date/end_date llegan con la migración 026; hasta entonces el resto debe seguir funcionando. */
  private datesReady: boolean | null = null;
  private async hasDateColumns(): Promise<boolean> {
    if (this.datesReady) return true;
    const { error } = await this.sb.client.from('projects').select('start_date, end_date').limit(1);
    this.datesReady = !error;
    return this.datesReady;
  }

  /** Normaliza las fechas del proyecto dentro del payload ('' → null) y valida el orden. */
  private async applyDates(payload: Record<string, unknown>) {
    const has = (k: string) => Object.prototype.hasOwnProperty.call(payload, k);
    if (!has('start_date') && !has('end_date')) return;
    const norm = (v: unknown) => { const s = String(v ?? '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
    const start = has('start_date') ? norm(payload.start_date) : undefined;
    const end = has('end_date') ? norm(payload.end_date) : undefined;
    if (start && end && end < start) throw new BadRequestException('La fecha de fin no puede ser anterior a la de inicio.');
    if (!(await this.hasDateColumns())) {
      delete payload.start_date; delete payload.end_date;
      if (start || end) throw new BadRequestException('Las fechas del proyecto todavía no se pueden guardar: falta ejecutar en Supabase la migración 026_project_dates.sql.');
      return;
    }
    if (start !== undefined) payload.start_date = start;
    if (end !== undefined) payload.end_date = end;
  }

  /** Las columnas kind/training llegan con la migración 030. */
  private kindReady: boolean | null = null;
  private async hasKindColumns(): Promise<boolean> {
    if (this.kindReady) return true;
    const { error } = await this.sb.client.from('projects').select('kind, training').limit(1);
    this.kindReady = !error;
    return this.kindReady;
  }

  /** Tipo de proyecto y datos de la formación: limpia el payload y valida lo mínimo. */
  private async applyKind(payload: Record<string, unknown>, isCreate: boolean, current?: any) {
    const has = (k: string) => Object.prototype.hasOwnProperty.call(payload, k);
    if (has('client_id') && !payload.client_id) payload.client_id = null;
    if (!(await this.hasKindColumns())) {
      if (payload.kind === 'training') throw new BadRequestException('Los proyectos de formación todavía no están disponibles: falta ejecutar en Supabase la migración 030_project_kind_training.sql.');
      delete payload.kind; delete payload.training;
      if (isCreate && !payload.client_id) throw new BadRequestException('Elige el cliente del proyecto.');
      if (payload.client_id === null) delete payload.client_id;
      return;
    }
    // Una formación no pertenece a ningún cliente: los clientes son sus alumnos.
    if ((payload.kind ?? current?.kind) === 'training') payload.client_id = null;
    if (isCreate && (payload.kind ?? 'client') === 'client' && !payload.client_id) throw new BadRequestException('Elige el cliente del proyecto.');
    if (has('training')) {
      const t = (payload.training ?? {}) as any;
      const num = (v: unknown) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
      const txt = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
      payload.training = {
        modality: ['presencial', 'online', 'mixta'].includes(t.modality) ? t.modality : 'presencial',
        location: txt(t.location, 200), audience: txt(t.audience, 600), features: txt(t.features, 3000),
        price: num(t.price), capacity: Math.round(num(t.capacity)), attendees: Math.round(num(t.attendees)),
        signup_url: txt(t.signup_url, 400), agent_notes: txt(t.agent_notes, 3000),
        agent_enabled: t.agent_enabled !== false,
        // El agente inscribe y envía la factura él solo: hay que activarlo a propósito en cada formación.
        agent_can_enroll: t.agent_can_enroll === true,
        // Comisión de Stripe por cobro: % + fijo. Por defecto la real de la cuenta (tarjeta europea + cambio de divisa).
        stripe_pct: t.stripe_pct === undefined || t.stripe_pct === '' || t.stripe_pct === null ? 5.4 : Math.min(100, Math.max(0, num(t.stripe_pct))),
        stripe_fixed: t.stripe_fixed === undefined || t.stripe_fixed === '' || t.stripe_fixed === null ? 0.3 : Math.max(0, num(t.stripe_fixed)),
        // Curso de Systeme.io al que se da acceso cuando el alumno paga (formaciones online).
        systeme_course: Number(t.systeme_course?.id) > 0 ? { id: Number(t.systeme_course.id), name: txt(t.systeme_course.name, 200), url: /^https:\/\//.test(String(t.systeme_course.url ?? '')) ? txt(t.systeme_course.url, 300) : '' } : null,
        // Los alumnos se gestionan con sus propias rutas: el formulario nunca los pisa.
        students: Array.isArray(current?.training?.students) ? current.training.students : [],
        expenses: (Array.isArray(t.expenses) ? t.expenses : [])
          .map((e: any) => ({ concept: txt(e?.concept, 120), amount: num(e?.amount) })).filter((e: any) => e.concept || e.amount).slice(0, 50),
      };
    }
  }

  async create(tenantId: string, dto: CreateProjectDto) {
    const sections = (dto.sections ?? []).map(s => ({ ...s, id: s.id ?? uuid(), status: s.status ?? 'pending' }));
    const total = sections.reduce((acc, s) => acc + (s.amount ?? 0), 0);
    const payload: Record<string, unknown> = { ...dto, tenant_id: tenantId, sections, total_amount: total };
    await this.applyDates(payload);
    await this.applyKind(payload, true);
    const created = await this.sb.create('projects', payload);
    await this.prepareCourse(payload);
    return created;
  }
  async update(tenantId: string, id: string, dto: UpdateProjectDto) {
    const payload: Record<string, unknown> = { ...dto };
    await this.applyDates(payload);
    const current = (await this.hasKindColumns())
      ? (await this.sb.client.from('projects').select('kind, training').eq('id', id).eq('tenant_id', tenantId).maybeSingle()).data
      : null;
    await this.applyKind(payload, false, current);
    if (dto.sections) {
      payload.sections = dto.sections.map(s => ({ ...s, id: s.id ?? uuid() }));
      payload.total_amount = dto.sections.reduce((a, s) => a + (s.amount ?? 0), 0);
    }
    const saved = await this.sb.update('projects', id, tenantId, payload);
    if (Number((payload.training as any)?.systeme_course?.id) !== Number(current?.training?.systeme_course?.id)) await this.prepareCourse(payload);
    return saved;
  }
  remove(tenantId: string, id: string) { return this.sb.remove('projects', id, tenantId); }

  /** Al asignar un curso se deja lista en Systeme.io la etiqueta + regla que da el acceso. Si falla, se reintenta al cobrar. */
  private async prepareCourse(payload: Record<string, unknown>) {
    const id = Number((payload.training as any)?.systeme_course?.id);
    if (id > 0) await this.systeme.prepareCourseAccess(id).catch(() => undefined);
  }

  systemeCourses() {
    return this.systeme.listCourses().catch((e: any) => { throw new BadRequestException(`No se han podido leer los cursos de Systeme.io: ${e.message}`); });
  }

  /** Panel de formaciones: cómo va cada formación abierta (plazas, cobros, beneficio). */
  async trainingsOverview(tenantId: string) {
    if (!(await this.hasKindColumns())) return [];
    const { data: projects } = await this.sb.client.from('projects')
      .select('id, name, status, start_date, end_date, sections, training, currency')
      .eq('tenant_id', tenantId).eq('kind', 'training').in('status', ['draft', 'active']);
    const list = (projects ?? []) as any[];
    if (!list.length) return [];
    const { data: invoices } = await this.sb.client.from('invoices')
      .select('project_id, client_id, status, total').eq('tenant_id', tenantId).eq('type', 'invoice').in('project_id', list.map(p => p.id));
    const num = (v: unknown) => Number(v) || 0;
    return list.map(p => {
      const t = p.training ?? {};
      const inv = ((invoices ?? []) as any[]).filter(i => i.project_id === p.id && i.status !== 'cancelled');
      const enrolled = Math.max(num(t.attendees), new Set([...studentIds(t), ...inv.map(i => i.client_id)]).size);
      const capacity = num(t.capacity);
      const price = num(t.price);
      const feeEach = price > 0 ? price * num(t.stripe_pct ?? 5.4) / 100 + num(t.stripe_fixed ?? 0.3) : 0;
      const expenses = (Array.isArray(t.expenses) ? t.expenses : []).reduce((a: number, e: any) => a + num(e?.amount), 0);
      const paid = inv.filter(i => i.status === 'paid');
      return {
        id: p.id, name: p.name, status: p.status, currency: p.currency ?? 'EUR',
        start: trainingStart(p).date, modality: t.modality ?? 'presencial', location: t.location ?? '',
        price, capacity, enrolled, remaining: capacity > 0 ? Math.max(0, capacity - enrolled) : null,
        paid: paid.length, pending: inv.length - paid.length,
        invoiced: inv.reduce((a, i) => a + num(i.total), 0), collected: paid.reduce((a, i) => a + num(i.total), 0),
        profit: (price - feeEach) * enrolled - expenses,
        course: t.systeme_course?.name ?? null,
      };
    }).sort((a, b) => (a.start ?? '9999').localeCompare(b.start ?? '9999'));
  }

  /* ── Alumnos de una formación ────────────────────────────────── */

  private async trainingProject(tenantId: string, id: string) {
    if (!(await this.hasKindColumns())) throw new BadRequestException('Las formaciones todavía no están disponibles: falta ejecutar en Supabase la migración 030_project_kind_training.sql.');
    const { data } = await this.sb.client.from('projects').select('id, name, kind, training, currency').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
    if (!data) throw new BadRequestException('Proyecto no encontrado.');
    if ((data as any).kind !== 'training') throw new BadRequestException('Este proyecto no es una formación.');
    return data as any;
  }

  /** Alumnos = clientes apuntados a la formación + clientes con una factura de la formación. */
  async students(tenantId: string, id: string) {
    const project = await this.trainingProject(tenantId, id);
    const listed: any[] = Array.isArray(project.training?.students) ? project.training.students : [];
    const { data: invoices } = await this.sb.client.from('invoices')
      .select('id, invoice_number, status, total, currency, client_id, payment_link')
      .eq('tenant_id', tenantId).eq('project_id', id).eq('type', 'invoice').order('created_at', { ascending: true });
    const live = ((invoices ?? []) as any[]).filter(i => i.status !== 'cancelled');
    const ids = [...new Set([...studentIds(project.training), ...live.map(i => i.client_id)])].filter(Boolean);
    if (!ids.length) return [];
    const { data: clients } = await this.sb.client.from('clients').select('id, name, company, email, phone_whatsapp').eq('tenant_id', tenantId).in('id', ids);
    const byId = new Map(((clients ?? []) as any[]).map(c => [c.id, c]));
    return ids.filter(cid => byId.has(cid)).map(cid => ({
      client: byId.get(cid),
      added_at: listed.find(s => s?.client_id === cid)?.added_at ?? null,
      access_at: listed.find(s => s?.client_id === cid)?.access_at ?? null,
      access_error: listed.find(s => s?.client_id === cid)?.access_error ?? null,
      invoices: live.filter(i => i.client_id === cid),
    }));
  }

  async addStudent(tenantId: string, id: string, clientId: string) {
    const project = await this.trainingProject(tenantId, id);
    const { data: client } = await this.sb.client.from('clients').select('id').eq('id', clientId).eq('tenant_id', tenantId).maybeSingle();
    if (!client) throw new BadRequestException('Cliente no encontrado.');
    const students: any[] = Array.isArray(project.training?.students) ? project.training.students : [];
    if (!students.some(s => s?.client_id === clientId)) {
      students.push({ client_id: clientId, added_at: new Date().toISOString() });
      await this.sb.update('projects', id, tenantId, { training: { ...(project.training ?? {}), students } });
    }
    return this.students(tenantId, id);
  }

  async removeStudent(tenantId: string, id: string, clientId: string) {
    const project = await this.trainingProject(tenantId, id);
    const students = (Array.isArray(project.training?.students) ? project.training.students : []).filter((s: any) => s?.client_id !== clientId);
    await this.sb.update('projects', id, tenantId, { training: { ...(project.training ?? {}), students } });
    return this.students(tenantId, id);
  }

  /** Formaciones que ha hecho (o tiene reservadas) un cliente, de la más reciente a la más antigua. */
  async clientTrainings(tenantId: string, clientId: string) {
    if (!(await this.hasKindColumns())) return [];
    return clientTrainingHistory(this.sb.client as any, tenantId, clientId);
  }

  /* ── Avisos de fecha de entrega ──────────────────────────────── */

  /** Días en los que se avisa: una semana antes, tres días, la víspera, el mismo día, y después cada semana de retraso. */
  private shouldWarn(days: number): boolean {
    return [7, 3, 1, 0].includes(days) || (days < 0 && (-days === 1 || -days % 7 === 0));
  }

  /** Proyectos y fases sin terminar cuya fecha de entrega toca avisar hoy (o todos los próximos si `all`). */
  async upcomingDeadlines(all = false) {
    if (!(await this.hasDateColumns())) return [];
    const { data, error } = await this.sb.client
      .from('projects').select('id, name, status, end_date, sections, client:clients(name)')
      .in('status', ['draft', 'active']);
    if (error) throw new BadRequestException(error.message);

    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
    const daysTo = (iso: string) => Math.round((Date.parse(iso.slice(0, 10)) - Date.parse(today)) / 86400000);
    const keep = (d: number) => (all ? d <= 7 : this.shouldWarn(d));

    const items: { project_id: string; project: string; client: string; what: string; date: string; days: number; link?: string }[] = [];
    for (const p of (data ?? []) as any[]) {
      if (p.end_date && keep(daysTo(p.end_date))) {
        items.push({ project_id: p.id, project: p.name, client: p.client?.name ?? '', what: 'Entrega del proyecto', date: p.end_date.slice(0, 10), days: daysTo(p.end_date) });
      }
      for (const s of Array.isArray(p.sections) ? p.sections : []) {
        if (!s?.due_date || ['completed', 'done'].includes(s.status)) continue;
        const d = daysTo(String(s.due_date));
        if (keep(d)) items.push({ project_id: p.id, project: p.name, client: p.client?.name ?? '', what: `Fase: ${s.name}${s.start_time ? ` (${String(s.start_time).slice(0, 5)}${s.end_time ? `–${String(s.end_time).slice(0, 5)}` : ''})` : ''}`, date: String(s.due_date).slice(0, 10), days: d });
      }
    }
    // Fechas y tareas con plazo de los informes de reunión (lo hablado en una videollamada también avisa).
    const { data: reports } = await this.sb.client.from('design_reports')
      .select('id, full_analysis, client:clients(name)').order('created_at', { ascending: false }).limit(80);
    const isIso = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
    for (const r of (reports ?? []) as any[]) {
      const a = r.full_analysis;
      if (a?.kind !== 'meeting') continue;
      const push = (what: string, date: string) => {
        const d = daysTo(date);
        // Solo las próximas o recién vencidas: no se arrastran avisos de informes viejos.
        if (d >= -7 && keep(d)) items.push({ project_id: '', project: a.title ?? 'Informe de reunión', client: r.client?.name ?? '', what, date, days: d, link: `/quotes/report/${r.id}` });
      };
      for (const p of a.responsibilities ?? []) for (const t of p.tasks ?? []) if (!t.done && isIso(t.due)) push(`${t.task} (${p.participant})`, t.due);
      for (const n of a.next_dates ?? []) if (isIso(n.date)) push(n.what, n.date);
    }
    return items.sort((a, b) => a.days - b.days);
  }

  /** Cada mañana a las 08:00 (hora peninsular): un único correo con lo que vence pronto o va con retraso. */
  @Cron('0 0 8 * * *', { timeZone: 'Europe/Madrid' })
  async sendDeadlineReminders() {
    if (LicenseService.blocked()) return;
    try {
      const items = await this.upcomingDeadlines();
      if (!items.length) return;
      const { data: tenant } = await this.sb.client.from('tenants').select('name, email, primary_color').limit(1).maybeSingle();
      const to = process.env.LEAD_NOTIFY_EMAIL || (tenant as any)?.email;
      if (!to) { this.logger.warn('Avisos de entrega: sin email de destino'); return; }
      const appUrl = (process.env.APP_URL ?? '').replace(/\/$/, '');
      await this.notifications.sendProjectDeadlinesEmail({ to, companyName: (tenant as any)?.name ?? '', primaryColor: (tenant as any)?.primary_color ?? undefined, appUrl, items });
      this.logger.log(`Avisos de entrega enviados: ${items.length}`);
    } catch (e: any) {
      this.logger.error(`Avisos de entrega: ${e.message}`);
    }
  }
}
