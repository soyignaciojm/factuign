import { Module, Injectable, Inject, Controller, Get, Post, Put, Delete, Body, Param, BadRequestException, NotFoundException } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN, SupabaseAdminProvider } from '../../config/supabase.provider';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/types';

const MISSING = 'Las tareas sueltas todavía no están disponibles: falta ejecutar en Supabase la migración 027_tasks.sql.';

/** Tareas sueltas: las que el usuario apunta a mano, sin venir de un informe de reunión. */
@Injectable()
export class TasksService {
  private ready: boolean | null = null;
  constructor(@Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient) {}

  /** La tabla llega con la migración 027; hasta entonces el resto del dashboard debe seguir funcionando. */
  async isReady(): Promise<boolean> {
    if (this.ready) return true;
    const { error } = await this.sb.from('tasks').select('id').limit(1);
    this.ready = !error;
    return this.ready;
  }

  private clean(body: any) {
    const out: Record<string, unknown> = {};
    if (body.title !== undefined) {
      const title = String(body.title ?? '').trim().slice(0, 300);
      if (!title) throw new BadRequestException('Escribe qué hay que hacer.');
      out.title = title;
    }
    if (body.notes !== undefined) out.notes = String(body.notes ?? '').trim().slice(0, 2000) || null;
    if (body.due_date !== undefined) out.due_date = /^\d{4}-\d{2}-\d{2}$/.test(String(body.due_date ?? '')) ? body.due_date : null;
    if (body.due_time !== undefined) out.due_time = /^\d{2}:\d{2}/.test(String(body.due_time ?? '')) ? String(body.due_time).slice(0, 5) : null;
    if (body.client_id !== undefined) out.client_id = body.client_id || null;
    if (body.project_id !== undefined) out.project_id = body.project_id || null;
    return out;
  }

  async list(tenantId: string) {
    if (!(await this.isReady())) return [];
    // Abiertas, y las completadas en los últimos 7 días para poder deshacer.
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
    const { data, error } = await this.sb.from('tasks').select('*, client:clients(id, name), project:projects(id, name)')
      .eq('tenant_id', tenantId).or(`done_at.is.null,done_at.gte.${weekAgo}`)
      .order('due_date', { ascending: true, nullsFirst: false }).order('created_at', { ascending: true });
    if (error) throw new BadRequestException(error.message);
    return data ?? [];
  }

  async create(tenantId: string, body: any) {
    if (!(await this.isReady())) throw new BadRequestException(MISSING);
    const row = this.clean(body ?? {});
    if (!row.title) throw new BadRequestException('Escribe qué hay que hacer.');
    const { data, error } = await this.sb.from('tasks').insert({ ...row, tenant_id: tenantId }).select().single();
    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async update(tenantId: string, id: string, body: any) {
    if (!(await this.isReady())) throw new BadRequestException(MISSING);
    const row = this.clean(body ?? {});
    if (body?.done !== undefined) row.done_at = body.done ? new Date().toISOString() : null;
    const { data, error } = await this.sb.from('tasks').update(row).eq('id', id).eq('tenant_id', tenantId).select().maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!data) throw new NotFoundException('Tarea no encontrada');
    return data;
  }

  async remove(tenantId: string, id: string) {
    if (!(await this.isReady())) throw new BadRequestException(MISSING);
    const { error } = await this.sb.from('tasks').delete().eq('id', id).eq('tenant_id', tenantId);
    if (error) throw new BadRequestException(error.message);
    return { ok: true };
  }
}

@Controller('tasks')
export class TasksController {
  constructor(private readonly svc: TasksService) {}
  @Get()        async list(@CurrentUser() u: AuthUser) { return { ready: await this.svc.isReady(), tasks: await this.svc.list(u.tenantId) }; }
  @Post()       create(@CurrentUser() u: AuthUser, @Body() body: any) { return this.svc.create(u.tenantId, body); }
  @Put(':id')   update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.svc.update(u.tenantId, id, body); }
  @Delete(':id') remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.remove(u.tenantId, id); }
}

@Module({ controllers: [TasksController], providers: [TasksService, SupabaseAdminProvider], exports: [TasksService] })
export class TasksModule {}
