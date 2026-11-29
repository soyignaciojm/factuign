import { Injectable } from '@nestjs/common';
import { SupabaseService } from '../../common/supabase.service';
import { ClientSummaryService } from './client-summary.service';
import { CreateClientDto, UpdateClientDto } from './dto/client.dto';

@Injectable()
export class ClientsService {
  constructor(private sb: SupabaseService, private summaries: ClientSummaryService) {}

  /**
   * Qué es cada cliente: de proyecto (tiene algún proyecto a su nombre) y/o alumno (está en alguna formación,
   * por estar apuntado o por tener una factura suya en ella).
   */
  private async segments(tenantId: string): Promise<{ projects: Map<string, string[]>; trainings: Map<string, string[]> }> {
    const projects = new Map<string, string[]>();
    const trainings = new Map<string, string[]>();
    const add = (m: Map<string, string[]>, id: string | null | undefined, name: string) => { if (id) m.set(id, [...new Set([...(m.get(id) ?? []), name])]); };
    let { data: rows, error } = await this.sb.client.from('projects').select('id, name, client_id, kind, training').eq('tenant_id', tenantId);
    // Antes de la migración 030 no hay tipo de proyecto: todos son de cliente.
    if (error) rows = (await this.sb.client.from('projects').select('id, name, client_id').eq('tenant_id', tenantId)).data as any;
    const formations = ((rows ?? []) as any[]).filter(p => p.kind === 'training');
    for (const p of (rows ?? []) as any[]) {
      if (p.kind === 'training') for (const s of Array.isArray(p.training?.students) ? p.training.students : []) add(trainings, s?.client_id, p.name);
      else add(projects, p.client_id, p.name);
    }
    if (formations.length) {
      const { data: inv } = await this.sb.client.from('invoices').select('client_id, project_id, status')
        .eq('tenant_id', tenantId).eq('type', 'invoice').in('project_id', formations.map(f => f.id));
      for (const i of (inv ?? []) as any[]) if (i.status !== 'cancelled') add(trainings, i.client_id, formations.find(f => f.id === i.project_id)?.name ?? 'Formación');
    }
    return { projects, trainings };
  }

  async list(tenantId: string, q: any) {
    const tagIds = typeof q.tags === 'string' && q.tags.length > 0 ? q.tags.split(',') : undefined;
    const seg = await this.segments(tenantId);
    const segment: string = ['project', 'training', 'none', 'no_contact'].includes(q.segment) ? q.segment : '';
    // Clientes que no responden (automático); los congelados o que no quieren la formación no cuentan.
    const silent = new Map<string, any>(((await this.summaries.noContactClients(tenantId).catch(() => [])) as any[]).map(c => [c.id, c] as [string, any]));
    const decorate = (res: any) => ({
      ...res,
      data: (res.data ?? []).map((c: any) => ({ ...c, client_projects: seg.projects.get(c.id) ?? [], client_trainings: seg.trainings.get(c.id) ?? [], no_contact: silent.has(c.id) ? { days: silent.get(c.id)!.days, attempts: silent.get(c.id)!.attempts } : null })),
      counts: { project: seg.projects.size, training: seg.trainings.size, no_contact: silent.size },
    });
    const empty = () => decorate({ data: [], total: 0, page: q.page ?? 1, limit: q.limit ?? 20 });

    let clientIds: string[] | undefined;
    if (tagIds) {
      // Filtrar por tags: primero resolver qué clientes tienen alguna de las tags pedidas
      const { data: matches } = await this.sb.client.from('crm_client_tags').select('client_id').in('tag_id', tagIds);
      clientIds = [...new Set((matches ?? []).map((m: any) => m.client_id))] as string[];
      if (clientIds.length === 0) return empty();
    }
    const inSegment = segment === 'project' ? [...seg.projects.keys()] : segment === 'training' ? [...seg.trainings.keys()] : segment === 'no_contact' ? [...silent.keys()] : undefined;
    if (inSegment) {
      clientIds = clientIds ? clientIds.filter(id => inSegment.includes(id)) : inSegment;
      if (clientIds.length === 0) return empty();
    }
    const others = segment === 'none' ? [...new Set([...seg.projects.keys(), ...seg.trainings.keys()])] : [];

    return decorate(await this.sb.paginate('clients', tenantId, { ...q, searchFields: ['name', 'email', 'company'] }, '*', query => {
      let r = clientIds ? query.in('id', clientIds) : query;
      if (others.length) r = r.not('id', 'in', `(${others.join(',')})`);
      return r;
    }));
  }
  get(tenantId: string, id: string) {
    return this.sb.findOne('clients', id, tenantId);
  }
  create(tenantId: string, dto: CreateClientDto) {
    return this.sb.create('clients', { ...dto, tenant_id: tenantId });
  }
  update(tenantId: string, id: string, dto: UpdateClientDto) {
    return this.sb.update('clients', id, tenantId, dto as Record<string, unknown>);
  }
  remove(tenantId: string, id: string) {
    return this.sb.remove('clients', id, tenantId);
  }
}
