import { Injectable, Inject, NotFoundException, BadRequestException } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { trainingStart, studentIds } from '../projects/training-history';

export type ClientStatus = 'active' | 'frozen' | 'not_interested';
const STATUSES: ClientStatus[] = ['active', 'frozen', 'not_interested'];

type Severity = 'late' | 'soon' | 'info';
export interface PendingItem { kind: string; text: string; date: string | null; days: number | null; severity: Severity; link: string; }
interface Step { label: string; done: boolean; detail: string; }
interface Enrollment {
  id: string; name: string; start: string | null; state: 'upcoming' | 'done'; modality: string;
  steps: Step[]; closed: boolean; missing: string;
}

const money = (n: number, cur = 'EUR') => new Intl.NumberFormat('es-ES', { style: 'currency', currency: cur || 'EUR' }).format(n || 0);
const niceDate = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('es-ES', { timeZone: 'UTC', day: 'numeric', month: 'long' }); };

/**
 * Resumen de un cliente: qué es (alumno, cliente de proyecto), en qué estado está y qué queda pendiente con él.
 * Todo sale de datos ya guardados (facturas, formaciones, proyectos, informes, citas, conversación); no usa IA,
 * así que lo que dice es exacto y se puede comprobar en la propia ficha.
 */
@Injectable()
export class ClientSummaryService {
  constructor(@Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient) {}

  async setStatus(tenantId: string, id: string, body: { status?: string; note?: string }) {
    if (!STATUSES.includes(body?.status as ClientStatus)) throw new BadRequestException('Estado no válido');
    const { data: client } = await this.sb.from('clients').select('custom_data').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
    if (!client) throw new NotFoundException('Cliente no encontrado');
    const custom = { ...(((client as any).custom_data ?? {}) as Record<string, unknown>) };
    custom.status = body.status;
    custom.status_note = String(body.note ?? '').trim().slice(0, 300);
    custom.status_at = new Date().toISOString();
    const { error } = await this.sb.from('clients').update({ custom_data: custom }).eq('id', id).eq('tenant_id', tenantId);
    if (error) throw new BadRequestException(error.message);
    return { status: custom.status, note: custom.status_note, at: custom.status_at };
  }

  async summary(tenantId: string, id: string) {
    const { data: client } = await this.sb.from('clients').select('*').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
    if (!client) throw new NotFoundException('Cliente no encontrado');
    const c = client as any;

    const tz = 'Europe/Madrid';
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
    const daysTo = (iso: string) => Math.round((Date.parse(iso.slice(0, 10)) - Date.parse(today)) / 86400000);
    const isIso = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v);
    const sev = (d: number | null): Severity => (d === null ? 'info' : d < 0 ? 'late' : d <= 7 ? 'soon' : 'info');

    // Las consultas que dependen de migraciones opcionales devuelven vacío si la tabla o la columna no existe.
    const safe = async <T>(q: PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> => { const r = await q; return r.error ? [] : (r.data ?? []); };
    const [invoices, projectsAll, reports, tasks, appts, convs, emails] = await Promise.all([
      safe<any>(this.sb.from('invoices').select('id, type, status, invoice_number, total, currency, due_date, project_id, created_at, paid_at, sent_at').eq('tenant_id', tenantId).eq('client_id', id).order('created_at', { ascending: false })),
      safe<any>(this.sb.from('projects').select('*').eq('tenant_id', tenantId)),
      safe<any>(this.sb.from('design_reports').select('id, full_analysis, created_at').eq('tenant_id', tenantId).eq('client_id', id).order('created_at', { ascending: false }).limit(30)),
      safe<any>(this.sb.from('tasks').select('id, title, due_date, done_at').eq('tenant_id', tenantId).eq('client_id', id).is('done_at', null)),
      safe<any>(this.sb.from('appointments').select('id, starts_at, status, meta').eq('tenant_id', tenantId).eq('client_id', id).in('status', ['confirmed', 'pending_confirmation']).gte('starts_at', new Date().toISOString()).order('starts_at', { ascending: true })),
      safe<any>(this.sb.from('whatsapp_conversations').select('id, phone, last_message_at, last_message, contact_data').eq('tenant_id', tenantId).eq('client_id', id).order('last_message_at', { ascending: false })),
      safe<any>(this.sb.from('client_emails').select('direction, subject, sent_at').eq('tenant_id', tenantId).eq('client_id', id).order('sent_at', { ascending: false }).limit(200)),
    ]);

    const pending: PendingItem[] = [];
    const add = (kind: string, text: string, date: string | null, link: string, severity?: Severity) => {
      const days = date ? daysTo(date) : null;
      pending.push({ kind, text, date: date ? date.slice(0, 10) : null, days, severity: severity ?? sev(days), link });
    };

    /* ── Facturas y presupuestos ── */
    const live = invoices.filter(i => i.type === 'invoice' && i.status !== 'cancelled');
    const paid = live.filter(i => i.status === 'paid');
    // Las rectificativas (importe negativo) no son facturas por cobrar.
    const unpaid = live.filter(i => !['paid', 'draft', 'refunded'].includes(i.status) && Number(i.total) > 0);
    const cur = live[0]?.currency ?? 'EUR';
    const sum = (l: any[]) => l.reduce((a, i) => a + (Number(i.total) || 0), 0);
    for (const i of unpaid) add('invoice', `Factura ${i.invoice_number} de ${money(Number(i.total), i.currency)} sin cobrar`, isIso(i.due_date) ? i.due_date : null, '/invoices', isIso(i.due_date) && daysTo(i.due_date) < 0 ? 'late' : 'soon');
    for (const i of live.filter(i => i.status === 'draft')) add('invoice', `Factura ${i.invoice_number} en borrador, sin enviar`, null, '/invoices', 'info');
    for (const q of invoices.filter(i => i.type === 'quote' && ['sent', 'viewed'].includes(i.status))) add('quote', `Presupuesto ${q.invoice_number} de ${money(Number(q.total), q.currency)} pendiente de respuesta`, null, '/quotes', 'soon');
    for (const q of invoices.filter(i => i.type === 'quote' && i.status === 'draft')) add('quote', `Presupuesto ${q.invoice_number} en borrador, sin enviar`, null, '/quotes', 'info');

    /* ── Formaciones: matrícula de cada una ── */
    const now = new Date();
    const hm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
    const enrollments: Enrollment[] = [];
    for (const p of projectsAll.filter(p => p.kind === 'training' && p.status !== 'cancelled')) {
      const t = p.training ?? {};
      const inv = live.find(i => i.project_id === p.id);
      const student = (Array.isArray(t.students) ? t.students : []).find((s: any) => s?.client_id === id);
      if (!inv && !student && !studentIds(t).includes(id)) continue;
      const { date, time } = trainingStart(p);
      const started = p.status === 'completed' || (!!date && (date < today || (date === today && time <= hm)));
      const price = Number(t.price) || 0;
      const course = Number(t.systeme_course?.id) > 0;
      const steps: Step[] = [{ label: 'Inscrito', done: true, detail: student?.added_at ? `desde el ${niceDate(student.added_at)}` : '' }];
      if (price > 0) {
        steps.push({ label: 'Factura emitida', done: !!inv && inv.status !== 'draft', detail: inv ? `${inv.invoice_number} · ${money(Number(inv.total), inv.currency)}` : 'sin factura' });
        steps.push({ label: 'Pagada', done: inv?.status === 'paid', detail: inv?.status === 'paid' && inv.paid_at ? `el ${niceDate(inv.paid_at)}` : '' });
      }
      if (course) steps.push({ label: 'Acceso al curso', done: !!student?.access_at, detail: student?.access_at ? `enviado el ${niceDate(student.access_at)}` : (student?.access_error ? 'ha fallado, se reintenta' : '') });
      const first = steps.find(s => !s.done);
      const missing = !first ? '' : first.label === 'Factura emitida' ? (inv ? 'enviarle la factura' : 'emitirle la factura')
        : first.label === 'Pagada' ? `que pague la factura ${inv?.invoice_number ?? ''} (${money(Number(inv?.total), inv?.currency)})`.replace('  ', ' ')
          : 'darle el acceso al curso';
      enrollments.push({ id: p.id, name: p.name, start: date, state: started ? 'done' : 'upcoming', modality: t.modality ?? 'presencial', steps, closed: !first, missing });
      if (first && !started) add('enrollment', `Matrícula de «${p.name}»: falta ${missing}`, date, `/projects/${p.id}`, date && daysTo(date) <= 7 ? 'soon' : 'info');
      else if (first && started && first.label === 'Pagada') add('enrollment', `«${p.name}» ya empezó y la factura sigue sin pagar`, date, `/projects/${p.id}`, 'late');
    }
    enrollments.sort((a, b) => (b.start ?? '').localeCompare(a.start ?? ''));

    /* ── Proyectos del cliente ── */
    const projects = projectsAll.filter(p => p.kind !== 'training' && p.client_id === id);
    const openProjects = projects.filter(p => ['draft', 'active'].includes(p.status));
    for (const p of openProjects) {
      const sections: any[] = Array.isArray(p.sections) ? p.sections : [];
      const todo = sections.filter(s => !['completed', 'done', 'cancelled'].includes(s.status));
      const dated = todo.filter(s => isIso(s.due_date)).sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
      for (const s of dated.filter(s => daysTo(s.due_date) < 0)) add('project', `«${p.name}»: la fase «${s.name}» va con retraso`, s.due_date, `/projects/${p.id}`, 'late');
      const next = dated.find(s => daysTo(s.due_date) >= 0);
      if (next) add('project', `«${p.name}»: siguiente fase «${String(next.name).trim()}»${next.start_time ? ` (${String(next.start_time).slice(0, 5)}${next.end_time ? `–${String(next.end_time).slice(0, 5)}` : ''})` : ''}`, next.due_date, `/projects/${p.id}`);
      else if (todo.length && !dated.length) add('project', `«${p.name}»: ${todo.length} ${todo.length === 1 ? 'fase pendiente' : 'fases pendientes'} sin fecha`, null, `/projects/${p.id}`, 'info');
      if (isIso(p.end_date)) add('project', `Entrega de «${p.name}»`, p.end_date, `/projects/${p.id}`);
      if (p.status === 'draft') add('project', `«${p.name}» sigue en borrador (sin activar)`, null, `/projects/${p.id}`, 'info');
    }

    /* ── Tareas de informes de reunión y tareas sueltas ── */
    for (const r of reports) {
      const a = r.full_analysis;
      if (a?.kind !== 'meeting') continue;
      for (const person of a.responsibilities ?? []) for (const task of person.tasks ?? []) {
        if (task.done || !String(task.task ?? '').trim()) continue;
        add('task', `${task.task} (${person.participant})`, isIso(task.due) ? task.due : null, `/quotes/report/${r.id}`);
      }
    }
    for (const t of tasks) add('task', t.title, isIso(t.due_date) ? t.due_date : null, '/');

    /* ── Citas, llamadas y conversación ── */
    for (const a of appts) {
      const d = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(a.starts_at));
      const h = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(a.starts_at));
      add('call', `Videollamada${a.meta?.subject ? `: ${a.meta.subject}` : ''} a las ${h}${a.status !== 'confirmed' ? ' (sin confirmar)' : ''}`, d, '/projects', 'soon');
    }
    let noInterest: any = null; let blocked = false; let lastContact: { at: string; channel: string; text: string } | null = null;
    for (const conv of convs) {
      const cd = conv.contact_data ?? {};
      const web = String(conv.phone ?? '').startsWith('web:');
      if (cd._call_request && !cd._call_request.done_at) add('phone', `Llamarle por teléfono: ${cd._call_request.about || 'quiere que le llames'}${cd._call_request.when ? ` (${cd._call_request.when})` : ''}`, null, `/whatsapp?conv=${conv.id}`, 'soon');
      if (cd._followup?.state === 'notified') add('followup', 'Se le pasó información, se le hizo seguimiento y no ha contestado', null, `/whatsapp?conv=${conv.id}`, 'info');
      if (cd._handoff_at && Date.now() - Date.parse(cd._handoff_at) < 14 * 86400000) add('handoff', `El agente te lo pasó a ti: ${String(cd._handoff_msg ?? '').slice(0, 120)}`, null, `/whatsapp?conv=${conv.id}`, 'soon');
      if (cd._no_interest && (!noInterest || cd._no_interest.at > noInterest.at)) noInterest = cd._no_interest;
      if (cd._blocked) blocked = true;
      if (conv.last_message_at && (!lastContact || conv.last_message_at > lastContact.at)) lastContact = { at: conv.last_message_at, channel: web ? 'Chat de la web' : 'WhatsApp', text: String(conv.last_message ?? '').slice(0, 140) };
    }

    // Correos: el más reciente cuenta como último contacto; si el último es suyo y nadie le ha contestado, es un pendiente.
    if (emails.length) {
      const e = emails[0];
      if (!lastContact || e.sent_at > lastContact.at) lastContact = { at: e.sent_at, channel: e.direction === 'in' ? 'Correo suyo' : 'Correo enviado', text: String(e.subject ?? '').slice(0, 140) };
      const lastManual = convs.map(cv => cv.last_message_at).filter(Boolean).sort().pop() ?? '';
      if (e.direction === 'in' && Date.now() - Date.parse(e.sent_at) < 14 * 86400000 && e.sent_at > lastManual) add('email', `Te escribió por correo el ${niceDate(e.sent_at)} y no consta respuesta: «${String(e.subject ?? '').slice(0, 90)}»`, null, '', 'soon');
    }

    const order: Record<Severity, number> = { late: 0, soon: 1, info: 2 };
    pending.sort((a, b) => order[a.severity] - order[b.severity] || (a.date ?? '9999').localeCompare(b.date ?? '9999'));

    /* ── Qué es y titular ── */
    const isStudent = enrollments.length > 0;
    const isProject = projects.length > 0;
    const type = isStudent && isProject ? 'both' : isStudent ? 'student' : isProject ? 'project' : 'contact';
    const custom = (c.custom_data ?? {}) as Record<string, any>;
    const status: ClientStatus = STATUSES.includes(custom.status) ? custom.status : 'active';
    const openEnrollment = enrollments.find(e => e.state === 'upcoming' && !e.closed);
    const nextTraining = enrollments.find(e => e.state === 'upcoming');
    const lastTraining = enrollments.find(e => e.state === 'done');
    const urgent = pending.find(p => p.severity !== 'info');

    let headline: string;
    if (status === 'not_interested') headline = `No quiere la formación${custom.status_note ? `: ${custom.status_note}` : noInterest?.detail ? `: ${noInterest.detail}` : '.'}`;
    else if (status === 'frozen') headline = `Cliente congelado${custom.status_note ? `: ${custom.status_note}` : ': no hay que hacer nada con él por ahora.'}`;
    else if (openEnrollment) headline = `Alumno de «${openEnrollment.name}»${openEnrollment.start ? ` (empieza el ${niceDate(openEnrollment.start)})` : ''}. Para cerrar la matrícula falta ${openEnrollment.missing}.`;
    else if (nextTraining) headline = `Alumno de «${nextTraining.name}»${nextTraining.start ? `, que empieza el ${niceDate(nextTraining.start)}` : ''}. Matrícula cerrada: no le falta nada.`;
    else if (isProject && openProjects.length) headline = `Cliente de proyecto con ${openProjects.length} ${openProjects.length === 1 ? 'proyecto abierto' : 'proyectos abiertos'}${urgent ? `. Lo más urgente: ${urgent.text.charAt(0).toLowerCase()}${urgent.text.slice(1)}${urgent.date ? ` (${niceDate(urgent.date)})` : ''}.` : '. Nada urgente ahora mismo.'}`;
    else if (isStudent && lastTraining) headline = `Antiguo alumno: su última formación fue «${lastTraining.name}»${lastTraining.start ? ` (${niceDate(lastTraining.start)})` : ''}.${urgent ? ` Pendiente: ${urgent.text.charAt(0).toLowerCase()}${urgent.text.slice(1)}.` : ''}`;
    else if (isProject) headline = `Cliente de proyecto sin proyectos abiertos ahora mismo.${urgent ? ` Pendiente: ${urgent.text.charAt(0).toLowerCase()}${urgent.text.slice(1)}.` : ''}`;
    else headline = urgent ? `Todavía sin proyecto ni formación. Pendiente: ${urgent.text.charAt(0).toLowerCase()}${urgent.text.slice(1)}.` : 'Todavía sin proyecto ni formación, y sin nada pendiente.';

    return {
      type, status, status_note: custom.status_note ?? '', status_at: custom.status_at ?? null,
      headline, blocked,
      no_interest: noInterest ? { at: noInterest.at, about: noInterest.about ?? '', reason: noInterest.reason ?? '', detail: noInterest.detail ?? '' } : null,
      pending: pending.slice(0, 25), pending_total: pending.length,
      enrollments,
      facts: {
        currency: cur,
        invoiced: sum(live.filter(i => i.status !== 'draft')), collected: sum(paid), outstanding: sum(unpaid),
        invoices: live.length, quotes: invoices.filter(i => i.type === 'quote').length,
        projects_open: openProjects.length, projects_total: projects.length,
        trainings_done: enrollments.filter(e => e.state === 'done').length, trainings_upcoming: enrollments.filter(e => e.state === 'upcoming').length,
        reports: reports.filter(r => r.full_analysis?.kind === 'meeting').length,
        emails: emails.length,
        last_contact: lastContact, client_since: c.created_at ?? null,
      },
    };
  }
}
