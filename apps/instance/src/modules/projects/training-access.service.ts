import { Injectable, Inject, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { SystemeMcpService } from '../systeme/systeme-mcp.service';
import { NotificationsService } from '../notifications/notifications.service';

/**
 * Acceso al curso online: cuando la factura de un alumno queda pagada y la formación tiene
 * un curso de Systeme.io asignado, se le da acceso al curso y se le avisa por correo.
 * Se revisa cada 2 minutos, así cubre cualquier vía de cobro (webhook de Stripe, «Verificar», marcar pagada).
 */
@Injectable()
export class TrainingAccessService {
  private readonly logger = new Logger(TrainingAccessService.name);
  private running = false;

  constructor(
    @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient,
    private readonly systeme: SystemeMcpService,
    private readonly notifications: NotificationsService,
  ) {}

  @Cron('*/2 * * * *')
  async cron() {
    if (this.running) return;
    this.running = true;
    try { await this.grantPending(); }
    catch (e: any) { this.logger.error(`grantPending: ${e.message}`); }
    finally { this.running = false; }
  }

  /** Da acceso a los alumnos con factura pagada que aún no lo tienen. Devuelve lo que ha hecho. */
  async grantPending(onlyProjectId?: string): Promise<{ client: string; training: string; ok: boolean; error?: string }[]> {
    let q = this.sb.from('projects').select('id, tenant_id, name, training').eq('kind', 'training').neq('status', 'cancelled');
    if (onlyProjectId) q = q.eq('id', onlyProjectId);
    const { data: projects, error } = await q;
    if (error) return []; // migración 030 sin aplicar u otro fallo: no hay nada que hacer
    const withCourse = ((projects ?? []) as any[]).filter(p => Number(p.training?.systeme_course?.id) > 0);
    if (!withCourse.length) return [];

    const { data: invoices } = await this.sb.from('invoices')
      .select('id, client_id, project_id, client:clients(id, name, email, phone_whatsapp)')
      .in('project_id', withCourse.map(p => p.id)).eq('type', 'invoice').eq('status', 'paid');
    const done: { client: string; training: string; ok: boolean; error?: string }[] = [];

    for (const p of withCourse) {
      const paid = ((invoices ?? []) as any[]).filter(i => i.project_id === p.id && i.client_id);
      if (!paid.length) continue;
      const students: any[] = Array.isArray(p.training.students) ? [...p.training.students] : [];
      let changed = false;
      for (const inv of paid) {
        let st = students.find(s => s?.client_id === inv.client_id);
        if (st?.access_at) continue;
        // Tras un fallo no se reintenta en cada pasada: una vez cada 30 minutos.
        if (st?.access_error_at && Date.now() - Date.parse(st.access_error_at) < 30 * 60000) continue;
        if (!st) { st = { client_id: inv.client_id, added_at: new Date().toISOString() }; students.push(st); }
        const client = inv.client ?? {};
        const course = p.training.systeme_course;
        const r = await this.systeme.grantCourseAccess({ name: client.name, email: client.email, phone: client.phone_whatsapp }, Number(course.id));
        if (r.ok) {
          // Enlace para entrar: el guardado con la formación o, si es antigua, se busca en Systeme.io.
          let courseUrl: string = course.url ?? '';
          if (!courseUrl) courseUrl = ((await this.systeme.listCourses().catch(() => [])) as { id: number; url: string }[]).find(c => c.id === Number(course.id))?.url ?? '';
          st.access_at = new Date().toISOString(); delete st.access_error; delete st.access_error_at;
          const { data: tenant } = await this.sb.from('tenants').select('name, primary_color').eq('id', p.tenant_id).single();
          await this.notifications.sendCourseAccessEmail({
            to: client.email, name: client.name ?? '', training: p.name, course: course.name ?? p.name, courseUrl,
            companyName: (tenant as any)?.name ?? '', primaryColor: (tenant as any)?.primary_color ?? undefined,
          }).catch((e: any) => this.logger.error(`sendCourseAccessEmail: ${e.message}`));
          this.logger.log(`Acceso al curso ${course.id} para el cliente ${inv.client_id} (${p.name})`);
        } else {
          st.access_error = String(r.error ?? 'error').slice(0, 200); st.access_error_at = new Date().toISOString();
        }
        changed = true;
        done.push({ client: client.name ?? inv.client_id, training: p.name, ok: r.ok, error: r.error });
      }
      if (changed) {
        // Se relee justo antes de guardar para no pisar un alumno añadido mientras tanto.
        const { data: fresh } = await this.sb.from('projects').select('training').eq('id', p.id).single();
        const current: any[] = Array.isArray((fresh as any)?.training?.students) ? (fresh as any).training.students : [];
        const merged = [...current];
        for (const s of students) {
          const i = merged.findIndex(m => m?.client_id === s.client_id);
          if (i >= 0) merged[i] = { ...merged[i], ...s }; else merged.push(s);
        }
        await this.sb.from('projects').update({ training: { ...((fresh as any)?.training ?? p.training), students: merged } }).eq('id', p.id);
      }
    }
    return done;
  }
}
