import type { SupabaseClient } from '@supabase/supabase-js';

export interface ClientTraining {
  id: string; name: string; status: string; date: string | null; end_date: string | null;
  modality: string; location: string; audience: string;
  /** done = ya empezó o terminó; upcoming = inscrito y aún no ha empezado. */
  state: 'done' | 'upcoming';
  invoice: { id: string; number: string; status: string; total: number; currency: string } | null;
}

/** Primer día (y hora) de una formación: su primera sesión con fecha o, si no hay, la fecha de inicio. */
export function trainingStart(p: any): { date: string | null; time: string } {
  const sessions = (Array.isArray(p.sections) ? p.sections : [])
    .filter((s: any) => /^\d{4}-\d{2}-\d{2}/.test(s?.due_date ?? '') && s.status !== 'cancelled')
    .map((s: any) => ({ date: String(s.due_date).slice(0, 10), time: String(s.start_time ?? '').slice(0, 5) }))
    .sort((a: any, b: any) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
  if (sessions[0]) return { date: sessions[0].date, time: sessions[0].time || '00:00' };
  return { date: p.start_date ? String(p.start_date).slice(0, 10) : null, time: '00:00' };
}

/** Ids de cliente apuntados como alumnos en la formación. */
export function studentIds(training: any): string[] {
  const list = Array.isArray(training?.students) ? training.students : [];
  return [...new Set(list.map((s: any) => String(s?.client_id ?? '')).filter(Boolean))] as string[];
}

/**
 * Historial de formaciones de un cliente: las formaciones en las que figura como alumno
 * o que tienen una factura suya. De la más reciente a la más antigua.
 */
export async function clientTrainingHistory(sb: SupabaseClient, tenantId: string, clientId: string, tz = 'Europe/Madrid'): Promise<ClientTraining[]> {
  const { data: projects, error } = await sb.from('projects')
    .select('id, name, status, start_date, end_date, sections, training, currency')
    .eq('tenant_id', tenantId).eq('kind', 'training').neq('status', 'cancelled');
  if (error || !projects?.length) return [];

  const { data: invoices } = await sb.from('invoices')
    .select('id, invoice_number, status, total, currency, project_id')
    .eq('tenant_id', tenantId).eq('client_id', clientId).eq('type', 'invoice').not('project_id', 'is', null);
  const byProject = new Map<string, any>();
  for (const i of (invoices ?? []) as any[]) if (i.status !== 'cancelled' && !byProject.has(i.project_id)) byProject.set(i.project_id, i);

  const now = new Date();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now);
  const hm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);

  const out: ClientTraining[] = [];
  for (const p of projects as any[]) {
    const inv = byProject.get(p.id);
    if (!inv && !studentIds(p.training).includes(clientId)) continue;
    const { date, time } = trainingStart(p);
    const started = p.status === 'completed' || (!!date && (date < today || (date === today && time <= hm)));
    out.push({
      id: p.id, name: p.name, status: p.status, date, end_date: p.end_date ? String(p.end_date).slice(0, 10) : null,
      modality: p.training?.modality ?? 'presencial', location: p.training?.location ?? '', audience: p.training?.audience ?? '',
      state: started ? 'done' : 'upcoming',
      invoice: inv ? { id: inv.id, number: inv.invoice_number, status: inv.status, total: Number(inv.total) || 0, currency: inv.currency ?? 'EUR' } : null,
    });
  }
  return out.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
}
