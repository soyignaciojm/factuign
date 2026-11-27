import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NotificationsService } from '../notifications/notifications.service';
import { SupabaseService } from '../../common/supabase.service';
import { CreateProjectDto, UpdateProjectDto } from './dto/project.dto';
import { randomUUID as uuid } from 'crypto';

@Injectable()
export class ProjectsService {
  private readonly logger = new Logger(ProjectsService.name);

  constructor(private sb: SupabaseService, private notifications: NotificationsService) {}

  list(tenantId: string, q: any) {
    return this.sb.paginate(
      'projects', tenantId,
      { ...q, searchFields: ['name'] },
      '*, client:clients(id,name,email,phone_whatsapp)',
      // Proyectos de un cliente concreto (ficha del cliente).
      (query: any) => (typeof q.client_id === 'string' && q.client_id ? query.eq('client_id', q.client_id) : query),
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
  private async applyKind(payload: Record<string, unknown>, isCreate: boolean) {
    const has = (k: string) => Object.prototype.hasOwnProperty.call(payload, k);
    if (has('client_id') && !payload.client_id) payload.client_id = null;
    if (!(await this.hasKindColumns())) {
      if (payload.kind === 'training') throw new BadRequestException('Los proyectos de formación todavía no están disponibles: falta ejecutar en Supabase la migración 030_project_kind_training.sql.');
      delete payload.kind; delete payload.training;
      if (isCreate && !payload.client_id) throw new BadRequestException('Elige el cliente del proyecto.');
      if (payload.client_id === null) delete payload.client_id;
      return;
    }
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
        // Comisión de Stripe por cobro: % + fijo. Por defecto la real de la cuenta (tarjeta europea + cambio de divisa).
        stripe_pct: t.stripe_pct === undefined || t.stripe_pct === '' || t.stripe_pct === null ? 5.4 : Math.min(100, Math.max(0, num(t.stripe_pct))),
        stripe_fixed: t.stripe_fixed === undefined || t.stripe_fixed === '' || t.stripe_fixed === null ? 0.3 : Math.max(0, num(t.stripe_fixed)),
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
    return this.sb.create('projects', payload);
  }
  async update(tenantId: string, id: string, dto: UpdateProjectDto) {
    const payload: Record<string, unknown> = { ...dto };
    await this.applyDates(payload);
    await this.applyKind(payload, false);
    if (dto.sections) {
      payload.sections = dto.sections.map(s => ({ ...s, id: s.id ?? uuid() }));
      payload.total_amount = dto.sections.reduce((a, s) => a + (s.amount ?? 0), 0);
    }
    return this.sb.update('projects', id, tenantId, payload);
  }
  remove(tenantId: string, id: string) { return this.sb.remove('projects', id, tenantId); }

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

    const items: { project_id: string; project: string; client: string; what: string; date: string; days: number }[] = [];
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
    return items.sort((a, b) => a.days - b.days);
  }

  /** Cada mañana a las 08:00 (hora peninsular): un único correo con lo que vence pronto o va con retraso. */
  @Cron('0 0 8 * * *', { timeZone: 'Europe/Madrid' })
  async sendDeadlineReminders() {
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
