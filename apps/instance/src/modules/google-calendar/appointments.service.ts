import { Injectable, Inject, Logger, forwardRef } from '@nestjs/common';
import { LicenseService } from '../license/license.service';
import { Cron } from '@nestjs/schedule';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { GoogleCalendarService } from './google-calendar.service';
import { WhatsappInboxService } from '../whatsapp/whatsapp-inbox.service';
import { YCloudProviderService } from '../whatsapp/ycloud-provider.service';
import { NotificationsService } from '../notifications/notifications.service';

/** Recordatorio del mismo día, unas horas antes, con botones para confirmar la asistencia o cambiar la cita. */
export const APPT_SAMEDAY_TEMPLATE = {
  name: 'recordatorio_cita_hoy',
  language: 'es_ES',
  category: 'UTILITY',
  bodyText: 'Hola {{1}}, te recuerdo que hoy a las {{2}} tienes tu cita. {{3}} ¿Nos confirmas que asistes?',
  example: ['Laura', '10:00', 'Dirección: Calle Mayor 12, Madrid.'],
  buttons: ['Sí, asisto', 'Cambiar cita'],
};

/** Recordatorio del día antes, con los mismos botones. */
export const APPT_DAYBEFORE_TEMPLATE = {
  name: 'recordatorio_cita_vispera',
  language: 'es_ES',
  category: 'UTILITY',
  bodyText: 'Hola {{1}}, te recuerdo tu cita del {{2}}. {{3}} ¿Nos confirmas que asistes?',
  example: ['Laura', 'lunes, 30 de noviembre, 10:00', 'Dirección: Calle Mayor 12, Madrid.'],
  buttons: ['Sí, asisto', 'Cambiar cita'],
};

export type ApptMode = 'online' | 'in_person';

/** Lo que el negocio ha elegido en «Agenda y reservas», con sus valores por defecto. */
export function bookingSettings(av: any): { mode: 'online' | 'in_person' | 'both'; address: string; dayBefore: boolean; hours: number } {
  const mode = ['online', 'in_person', 'both'].includes(av?.mode) ? av.mode : 'online';
  const h = Number(av?.remind_hours);
  return {
    mode, address: String(av?.address ?? '').trim().slice(0, 200),
    dayBefore: av?.remind_day_before !== false,
    hours: Number.isFinite(h) && h >= 1 && h <= 12 ? Math.round(h) : 2,
  };
}

/**
 * Orquesta la reserva de citas por el agente IA: crea el evento en Google Calendar,
 * registra la cita en `appointments`, y gestiona confirmación/cambio vía botones de WhatsApp.
 * Recordatorio automático antes de la cita con un @Cron.
 */
@Injectable()
export class AppointmentsService {
  private readonly logger = new Logger(AppointmentsService.name);

  constructor(
    @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient,
    private readonly calendar: GoogleCalendarService,
    @Inject(forwardRef(() => WhatsappInboxService)) private readonly whatsapp: WhatsappInboxService,
    private readonly ycloud: YCloudProviderService,
    private readonly notifications: NotificationsService,
  ) {}

  /** La columna `meta` llega con la migración 029; sin ella las citas siguen funcionando, sin enlace ni correos. */
  private metaColumn: boolean | null = null;
  private async hasMeta(): Promise<boolean> {
    if (this.metaColumn) return true;
    const { error } = await this.sb.from('appointments').select('meta').limit(1);
    this.metaColumn = !error;
    return this.metaColumn;
  }

  private async patchMeta(id: string, current: Record<string, any>, patch: Record<string, any>) {
    if (!(await this.hasMeta())) return;
    await this.sb.from('appointments').update({ meta: { ...current, ...patch } }).eq('id', id);
  }

  /** Genera (o actualiza) el resumen del motivo de la cita a partir de la conversación de WhatsApp. */
  async refreshBrief(tenantId: string, id: string): Promise<Record<string, any> | null> {
    if (!(await this.hasMeta())) return null;
    const { data: appt } = await this.sb.from('appointments').select('id, conversation_id, meta, created_at').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
    if (!appt || !(appt as any).conversation_id) return null;
    const brief = await this.whatsapp.buildCallBrief(tenantId, (appt as any).conversation_id, (appt as any).meta?.subject ?? '', (appt as any).created_at);
    if (!brief) return null;
    // Lo que el agente anotó al reservar completa lo que no se haya podido sacar de la conversación.
    const d = ((appt as any).meta?.details ?? {}) as Record<string, any>;
    const txt = (v: unknown) => String(v ?? '').trim().slice(0, 400);
    if (['formacion_empresa', 'centro_formacion'].includes(d.reason_type)) brief.type = 'formacion';
    else if (d.reason_type === 'consultoria_ia') brief.type = 'proyecto';
    if (d.reason_type === 'centro_formacion' && !/centro|academia/i.test(brief.summary ?? '')) brief.summary = `${brief.summary ? `${brief.summary} ` : ''}(Colaboración con un centro de formación)`.trim();
    brief.what = brief.what || txt(d.need);
    brief.people = brief.people || txt(d.people);
    brief.deadline = brief.deadline || txt(d.deadline);
    brief.budget = brief.budget || txt(d.budget);
    brief.company = brief.company || txt(d.company);
    const wanted: [string, string][] = brief.type === 'formacion'
      ? [['what', 'qué formación'], ['people', 'para cuántas personas'], ['budget', 'presupuesto']]
      : brief.type === 'proyecto' ? [['what', 'tipo de proyecto'], ['need', 'qué necesita'], ['deadline', 'para cuándo'], ['budget', 'presupuesto estimado']] : [];
    brief.missing = wanted.filter(([k]) => !brief[k]).map(([, label]) => label);
    // Se relee la cita antes de guardar: mientras tanto puede haberse confirmado o enviado un recordatorio.
    const { data: fresh } = await this.sb.from('appointments').select('meta').eq('id', id).single();
    await this.patchMeta(id, (fresh as any)?.meta ?? (appt as any).meta ?? {}, { brief });
    return brief;
  }

  private firstName(full?: string | null): string {
    return String(full ?? '').trim().split(/\s+/)[0] ?? '';
  }

  /** Crea en YCloud las dos plantillas de recordatorio que falten (quedan pendientes de que WhatsApp las apruebe). */
  async ensureReminderTemplates(): Promise<{ ok: boolean; templates?: Record<string, string>; error?: string }> {
    try {
      const all = await this.ycloud.listTemplates() as any[];
      const out: Record<string, string> = {};
      for (const t of [APPT_SAMEDAY_TEMPLATE, APPT_DAYBEFORE_TEMPLATE]) {
        const existing = all.find(x => x.name === t.name);
        if (existing) { out[t.name] = existing.status; continue; }
        const components: any[] = [
          { type: 'BODY', text: t.bodyText, example: { body_text: [t.example] } },
          { type: 'BUTTONS', buttons: t.buttons.map((text: string) => ({ type: 'QUICK_REPLY', text })) },
        ];
        const created: any = await this.ycloud.createTemplate({ name: t.name, category: t.category, language: t.language, components });
        out[t.name] = created?.status ?? 'PENDING';
      }
      return { ok: true, templates: out };
    } catch (e: any) {
      return { ok: false, error: JSON.stringify(e?.response?.data ?? e?.message).slice(0, 300) };
    }
  }

  /** Estado de las plantillas de recordatorio en WhatsApp, sin crear nada. */
  async reminderTemplatesStatus(): Promise<{ ok: boolean; templates?: Record<string, string>; error?: string }> {
    try {
      const all = await this.ycloud.listTemplates() as any[];
      const out: Record<string, string> = {};
      for (const t of [APPT_SAMEDAY_TEMPLATE, APPT_DAYBEFORE_TEMPLATE]) out[t.name] = all.find(x => x.name === t.name)?.status ?? 'MISSING';
      return { ok: true, templates: out };
    } catch (e: any) {
      return { ok: false, error: JSON.stringify(e?.response?.data ?? e?.message).slice(0, 300) };
    }
  }

  private async settings(tenantId: string) {
    const { data } = await this.sb.from('tenants').select('agent_availability').eq('id', tenantId).single();
    return bookingSettings((data as any)?.agent_availability);
  }

  /** Tipo de una cita concreta: el que se pidió si el negocio ofrece los dos; si no, el único que ofrece. */
  private async resolveMode(tenantId: string, asked?: string | null): Promise<ApptMode> {
    const cfg = await this.settings(tenantId);
    if (cfg.mode !== 'both') return cfg.mode;
    return asked === 'in_person' ? 'in_person' : 'online';
  }

  /** Frase con el sitio o el enlace de la cita, para los mensajes a la persona. */
  private whereLine(meta: Record<string, any>): string {
    if (meta.mode === 'in_person') return meta.address ? `Dirección: ${meta.address}.` : 'Te esperamos.';
    return meta.meet_link ? `Enlace para conectarte: ${meta.meet_link}` : 'Te esperamos.';
  }

  /** Correo al dueño: cita nueva o cita que alguien quiere cambiar. (Quien reserva recibe los suyos con `sendCallEmail`.) */
  private async notifyOwner(tenantId: string, kind: 'new' | 'change', appt: any): Promise<void> {
    try {
      const { data: tenant } = await this.sb.from('tenants').select('email, name').eq('id', tenantId).single();
      // Mismo destino que el resto de avisos al negocio: LEAD_NOTIFY_EMAIL si está definido; si no, el correo de Empresa.
      const to = String(process.env.LEAD_NOTIFY_EMAIL || (tenant as any)?.email || '').trim();
      if (!to) return;
      const meta = (appt.meta ?? {}) as Record<string, any>;
      let phone = '';
      if (appt.conversation_id) {
        const { data: conv } = await this.sb.from('whatsapp_conversations').select('phone').eq('id', appt.conversation_id).maybeSingle();
        phone = (conv as any)?.phone ?? '';
      }
      const base = (process.env.APP_URL ?? '').replace(/\/$/, '');
      await this.notifications.sendOwnerAppointmentEmail({
        to, kind, who: meta.name || phone || 'Un contacto', phone,
        when: await this.calendar.formatForClient(tenantId, new Date(appt.starts_at)),
        mode: meta.mode === 'in_person' ? 'in_person' : 'online', where: meta.mode === 'in_person' ? (meta.address ?? '') : (meta.meet_link ?? ''),
        subject: meta.subject ?? '', inboxUrl: appt.conversation_id ? `${base}/whatsapp?conv=${appt.conversation_id}` : `${base}/whatsapp`,
      });
    } catch (e: any) { this.logger.warn(`correo al dueño de la cita ${appt?.id}: ${e.message}`); }
  }

  private async slotMinutes(tenantId: string): Promise<number> {
    const { data } = await this.sb.from('tenants').select('agent_availability').eq('id', tenantId).single();
    return (data as any)?.agent_availability?.slot_minutes ?? 30;
  }

  /**
   * Reserva desde el agente. Si la fecha pedida está libre, crea la cita (pending_confirmation) +
   * evento en Google y manda botones Confirmar/Cambiar. Si no encaja, ofrece huecos de ese día por lista.
   * Devuelve el texto que debe responder el agente (o null si ya envió una interacción propia).
   */
  async bookFromAgent(params: {
    tenantId: string; conversationId: string; clientId?: string | null;
    date?: string; time?: string; subject?: string; clientName?: string; clientEmail?: string;
    details?: Record<string, unknown>; mode?: string;
  }): Promise<{ handled: boolean; reply?: string }> {
    const { tenantId, conversationId } = params;
    const mode = await this.resolveMode(tenantId, params.mode);
    const minutes = await this.slotMinutes(tenantId);

    const preferred = params.date && params.time
      ? await this.calendar.resolveWallTime(tenantId, params.date, params.time)
      : null;
    if (preferred && preferred.getTime() > Date.now()) {
      const end = new Date(preferred.getTime() + minutes * 60_000);
      if (await this.calendar.isFree(tenantId, preferred, end)) {
        await this.createAndAskConfirmation({ ...params, mode, start: preferred, end });
        return { handled: true };
      }
    }

    // No hay hora válida/libre: ofrecer huecos. Usa el día pedido o el día siguiente.
    const dateStr = params.date || new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(new Date(Date.now() + 86_400_000));
    const slots = await this.calendar.findSlots(tenantId, dateStr, 6);
    if (slots.length === 0) {
      return { handled: false, reply: 'Ahora mismo no tengo huecos disponibles ese día. ¿Te viene bien otro día?' };
    }
    const rows = await Promise.all(slots.map(async (s) => ({
      id: `appt_slot:${s.start.toISOString()}|${mode}`,
      title: (await this.calendar.formatForClient(tenantId, s.start)).slice(0, 24),
      description: params.subject?.slice(0, 60),
    })));
    await this.whatsapp.sendList(tenantId, conversationId, {
      bodyText: 'Estos son los próximos huecos disponibles. Elige el que prefieras:',
      buttonLabel: 'Ver horarios',
      sections: [{ title: 'Huecos', rows: rows.slice(0, 10) }],
    });
    return { handled: true };
  }

  /** Crea la cita + evento Google y pide confirmación por botones. */
  private async createAndAskConfirmation(params: {
    tenantId: string; conversationId: string; clientId?: string | null;
    start: Date; end: Date; subject?: string; clientName?: string; clientEmail?: string; details?: Record<string, unknown>; mode?: string;
  }): Promise<void> {
    const { tenantId, conversationId } = params;
    const cfg = await this.settings(tenantId);
    const mode: ApptMode = cfg.mode === 'both' ? (params.mode === 'in_person' ? 'in_person' : 'online') : cfg.mode;
    // Si no se pasaron, nombre y email salen de la ficha del cliente o de lo captado en la conversación.
    let name = params.clientName ?? '';
    // El modelo a veces rellena el email con texto («ya lo tenemos»): solo vale si es una dirección de verdad.
    let email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(params.clientEmail ?? '').trim()) ? String(params.clientEmail).trim() : '';
    if (!name || !email) {
      const { data: conv } = await this.sb.from('whatsapp_conversations').select('contact_data, client:clients(name, email)').eq('id', conversationId).maybeSingle();
      name = name || (conv as any)?.client?.name || (conv as any)?.contact_data?.name || '';
      email = email || (conv as any)?.client?.email || (conv as any)?.contact_data?.email || '';
    }
    const title = params.subject ? `Cita: ${params.subject}` : `Cita con ${name || 'un contacto'}`;
    const event = await this.calendar.createMeetEvent(tenantId, {
      start: params.start, end: params.end, summary: title,
      description: `Reservada por el agente de WhatsApp (${mode === 'in_person' ? 'presencial' : 'en línea'}).${name ? ` Contacto: ${name}.` : ''}${email ? ` Correo: ${email}.` : ''}`,
      location: mode === 'in_person' ? cfg.address : undefined,
    }, mode === 'online');
    const eventId = event?.id ?? null;

    const { data: appt } = await this.sb.from('appointments').insert({
      tenant_id: tenantId, client_id: params.clientId ?? null, conversation_id: conversationId,
      google_event_id: eventId, starts_at: params.start.toISOString(), ends_at: params.end.toISOString(),
      title, status: 'pending_confirmation', created_by: 'agent',
      ...((await this.hasMeta()) ? { meta: { mode, address: mode === 'in_person' ? cfg.address : '', meet_link: mode === 'online' ? (event?.meetLink ?? null) : null, email, name, subject: params.subject ?? '', details: params.details ?? null } } : {}),
    }).select('id').single();

    // Ficha previa de la reunión (motivo, para cuántos, presupuesto…): se prepara aparte, sin frenar la reserva.
    if (appt?.id) this.refreshBrief(tenantId, appt.id).catch((e: any) => this.logger.warn(`resumen de la cita ${appt.id}: ${e.message}`));

    const when = await this.calendar.formatForClient(tenantId, params.start);
    await this.whatsapp.sendButtons(tenantId, conversationId, {
      bodyText: `Te propongo una cita ${mode === 'in_person' ? `presencial${cfg.address ? ` en ${cfg.address}` : ''}` : 'en línea'} para el ${when}. ¿La confirmas?`,
      buttons: [
        { id: `appt_confirm:${appt?.id}`, title: 'Confirmar' },
        { id: `appt_reschedule:${appt?.id}`, title: 'Cambiar cita' },
      ],
    });
  }

  /** El cliente eligió un hueco de la lista (reply_id `appt_slot:<iso>`). */
  async handleSlotChoice(tenantId: string, conversationId: string, clientId: string | null, iso: string): Promise<void> {
    const minutes = await this.slotMinutes(tenantId);
    // El hueco llega como «<fecha ISO>|<tipo de cita>»; los antiguos no traen tipo.
    const [isoPart, mode] = String(iso).split('|');
    const start = new Date(isoPart);
    if (isNaN(start.getTime())) return;
    const end = new Date(start.getTime() + minutes * 60_000);
    // La hora viene en el botón, es decir, de fuera: solo vale si es uno de los huecos que se ofrecen
    // (dentro del horario, en el futuro y libre), no cualquier fecha que alguien escriba ahí.
    if (!(await this.calendar.isOfferedSlot(tenantId, start))) {
      await this.whatsapp.sendText(tenantId, conversationId, 'Vaya, ese hueco se acaba de ocupar. ¿Probamos con otro?');
      return;
    }
    await this.createAndAskConfirmation({ tenantId, conversationId, clientId, start, end, mode });
  }

  /** Botón Confirmar. */
  async confirm(tenantId: string, conversationId: string, appointmentId: string): Promise<void> {
    const { data: appt } = await this.sb.from('appointments')
      .select('*').eq('id', appointmentId).eq('tenant_id', tenantId).single();
    // Una cita solo se confirma desde su propia conversación: el identificador solo no da derecho a nada.
    if (!appt || (appt.conversation_id && appt.conversation_id !== conversationId)) return;
    const wasConfirmed = appt.status === 'confirmed';
    // Una cita que ya se cambió o que ya pasó no se puede confirmar desde un botón antiguo.
    if (!['confirmed', 'pending_confirmation'].includes(appt.status) || Date.parse(appt.starts_at) < Date.now()) {
      await this.whatsapp.sendText(tenantId, conversationId, 'Esa cita ya no está vigente. Si quieres, dime qué día te viene bien y buscamos otra.');
      return;
    }
    const meta = (appt.meta ?? {}) as Record<string, any>;
    const when = await this.calendar.formatForClient(tenantId, new Date(appt.starts_at));
    const where = this.whereLine(meta);
    if (wasConfirmed) {
      // Respuesta a un recordatorio («Sí, asisto»): no se repite la confirmación ni el aviso al dueño.
      await this.patchMeta(appointmentId, meta, { attending_at: new Date().toISOString() });
      await this.whatsapp.sendText(tenantId, conversationId, `¡Genial, nos vemos el ${when}!\n${where}`);
      return;
    }
    const patch = { confirmed_at: new Date().toISOString() };
    await this.sb.from('appointments').update({ status: 'confirmed', ...((await this.hasMeta()) ? { meta: { ...meta, ...patch } } : {}) }).eq('id', appointmentId);
    this.refreshBrief(tenantId, appt.id).catch(() => undefined);
    const mail = meta.email ? `\nTe acabo de enviar ${meta.mode === 'in_person' ? 'los datos' : 'el enlace'} también por correo.` : '';
    await this.whatsapp.sendText(tenantId, conversationId, `¡Perfecto! Tu cita del ${when} queda confirmada.\n${where}${mail}`);
    // Correo de confirmación a la persona que reserva (si hay dirección) y aviso al dueño.
    if (!meta.confirm_email_at) {
      const sent = await this.sendCallEmail(tenantId, 'confirm', { ...appt, meta: { ...meta, ...patch } }, when).catch(() => false);
      if (sent) {
        // Se relee: la ficha previa de la reunión puede haberse guardado mientras tanto.
        const { data: fresh } = await this.sb.from('appointments').select('meta').eq('id', appointmentId).single();
        await this.patchMeta(appointmentId, (fresh as any)?.meta ?? { ...meta, ...patch }, { confirm_email_at: new Date().toISOString() });
      }
    }
    await this.notifyOwner(tenantId, 'new', { ...appt, meta: { ...meta, ...patch } });
  }

  /** Botón Cambiar: cancela la cita actual y ofrece nuevos huecos. */
  async startReschedule(tenantId: string, conversationId: string, clientId: string | null, appointmentId: string): Promise<void> {
    const { data: appt } = await this.sb.from('appointments')
      .select('*').eq('id', appointmentId).eq('tenant_id', tenantId).single();
    // Lo mismo al cambiarla: si la cita es de otra conversación, no se toca ni se ofrece nada.
    if (appt && appt.conversation_id && appt.conversation_id !== conversationId) return;
    const mode = (appt as any)?.meta?.mode ?? '';
    if (appt && ['confirmed', 'pending_confirmation'].includes(appt.status)) {
      // La hora queda libre en la agenda en el momento.
      if (appt.google_event_id) await this.calendar.deleteEvent(tenantId, appt.google_event_id);
      await this.sb.from('appointments').update({ status: 'rescheduled' }).eq('id', appointmentId);
      // Solo se avisa al dueño si la cita ya estaba confirmada: una propuesta sin confirmar no le había llegado.
      if (appt.status === 'confirmed') await this.notifyOwner(tenantId, 'change', appt);
    }
    const dateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(new Date(Date.now() + 86_400_000));
    const slots = await this.calendar.findSlots(tenantId, dateStr, 6);
    if (slots.length === 0) {
      await this.whatsapp.sendText(tenantId, conversationId, 'Sin problema. ¿Qué día te vendría mejor?');
      return;
    }
    const rows = await Promise.all(slots.map(async (s) => ({
      id: `appt_slot:${s.start.toISOString()}|${mode}`,
      title: (await this.calendar.formatForClient(tenantId, s.start)).slice(0, 24),
    })));
    await this.whatsapp.sendList(tenantId, conversationId, {
      bodyText: 'Claro, elige un nuevo horario:',
      buttonLabel: 'Ver horarios',
      sections: [{ title: 'Huecos', rows: rows.slice(0, 10) }],
    });
  }

  /** Correo a la persona que reserva: confirmación, día antes o el mismo día. Con el enlace (en línea) o la dirección (presencial). */
  private async sendCallEmail(tenantId: string, kind: 'confirm' | 'day_before' | 'hour_before', appt: any, when: string, hours?: number): Promise<boolean> {
    const meta = { ...((appt.meta ?? {}) as Record<string, any>) };
    // Si la cita se guardó sin una dirección válida, se usa la de la ficha del cliente.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(meta.email ?? '')) && appt.client_id) {
      const { data: client } = await this.sb.from('clients').select('email, name').eq('id', appt.client_id).maybeSingle();
      meta.email = (client as any)?.email ?? '';
      meta.name = meta.name || (client as any)?.name || '';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(meta.email ?? ''))) return false;
    const { data: tenant } = await this.sb.from('tenants').select('name, primary_color').eq('id', tenantId).single();
    return this.notifications.sendCallEmail({
      to: meta.email, kind, name: this.firstName(meta.name), when, meetLink: meta.meet_link ?? '',
      subject: meta.subject ?? '', companyName: (tenant as any)?.name ?? '', primaryColor: (tenant as any)?.primary_color ?? undefined,
      mode: meta.mode === 'in_person' ? 'in_person' : 'online', address: meta.address ?? '', hours,
    });
  }

  /**
   * Recordatorios de las citas confirmadas, por WhatsApp con botones «Sí, asisto» / «Cambiar cita» y, si la persona
   * dejó su correo, también por correo en el mismo momento:
   *  - el día antes (24 h), si el negocio lo tiene activado y la cita se confirmó con más de 24 h de margen;
   *  - el mismo día, las horas antes que haya elegido el negocio (2 por defecto). Este sale siempre, salvo
   *    que la cita se haya confirmado ya dentro de ese margen: entonces la persona acaba de decir que sí.
   */
  @Cron('*/5 * * * *')
  async sendReminders(): Promise<void> {
    if (LicenseService.blocked()) return;
    const now = Date.now();
    const { data: due } = await this.sb.from('appointments')
      .select('*').eq('status', 'confirmed')
      .lte('starts_at', new Date(now + 24 * 3_600_000).toISOString())
      .gte('starts_at', new Date(now).toISOString())
      .limit(100);
    if (!due?.length) return;
    const hasMeta = await this.hasMeta();
    const cfgs = new Map<string, ReturnType<typeof bookingSettings>>();

    for (const appt of due as any[]) {
      try {
        if (!cfgs.has(appt.tenant_id)) cfgs.set(appt.tenant_id, await this.settings(appt.tenant_id));
        const cfg = cfgs.get(appt.tenant_id)!;
        const meta = (appt.meta ?? {}) as Record<string, any>;
        const startsAt = Date.parse(appt.starts_at);
        const minutesLeft = (startsAt - now) / 60000;
        const confirmedAt = Date.parse(meta.confirmed_at ?? appt.created_at ?? '') || 0;
        const where = this.whereLine(meta);
        const name = this.firstName(meta.name) || 'hola';
        const buttons = [`appt_confirm:${appt.id}`, `appt_reschedule:${appt.id}`];

        // ── El día antes ──
        if (!appt.reminder_sent_at && minutesLeft > cfg.hours * 60 + 60) {
          // Se marca siempre (también cuando no toca enviarlo) para no volver a mirarla en cada pasada.
          const { data: claimed } = await this.sb.from('appointments')
            .update({ reminder_sent_at: new Date().toISOString() })
            .eq('id', appt.id).is('reminder_sent_at', null).select('id').maybeSingle();
          const bookedInTime = confirmedAt <= startsAt - 24 * 3_600_000;
          if (claimed && cfg.dayBefore && bookedInTime) {
            const when = await this.calendar.formatForClient(appt.tenant_id, new Date(appt.starts_at));
            if (appt.conversation_id) await this.sendReminder(appt, APPT_DAYBEFORE_TEMPLATE.name, [name, when, where], buttons, `Te recuerdo tu cita del ${when}. ${where} ¿Nos confirmas que asistes?`, { name: 'recordatorio_videollamada_vispera', buttons: true });
            await this.sendCallEmail(appt.tenant_id, 'day_before', appt, when).catch((err: any) => this.logger.error(`correo víspera ${appt.id}: ${err.message}`));
          }
        }

        // ── El mismo día, N horas antes ──
        if (hasMeta && minutesLeft <= cfg.hours * 60 && !meta.hour_reminder_at) {
          // Se marca antes de enviar: si dos ejecuciones coinciden, solo una gana.
          const { data: fresh } = await this.sb.from('appointments').select('meta, status').eq('id', appt.id).single();
          if ((fresh as any)?.status !== 'confirmed' || (fresh as any)?.meta?.hour_reminder_at) continue;
          await this.patchMeta(appt.id, (fresh as any)?.meta ?? meta, { hour_reminder_at: new Date().toISOString() });
          const justConfirmed = confirmedAt > startsAt - cfg.hours * 3_600_000;
          if (justConfirmed) continue;
          if (appt.conversation_id) {
            const hour = new Intl.DateTimeFormat('es-ES', { timeZone: await this.calendar.timezone(appt.tenant_id), hour: '2-digit', minute: '2-digit' }).format(new Date(appt.starts_at));
            await this.sendReminder(appt, APPT_SAMEDAY_TEMPLATE.name, [name, hour, where], buttons, `Te recuerdo que hoy a las ${hour} tienes tu cita. ${where} ¿Nos confirmas que asistes?`, { name: 'recordatorio_videollamada', buttons: false });
          }
          const when = await this.calendar.formatForClient(appt.tenant_id, new Date(appt.starts_at));
          await this.sendCallEmail(appt.tenant_id, 'hour_before', appt, when, cfg.hours).catch((err: any) => this.logger.error(`correo del mismo día ${appt.id}: ${err.message}`));
        }
      } catch (err: any) { this.logger.warn(`recordatorio de la cita ${appt.id}: ${err.message}`); }
    }
  }

  /** Envía un recordatorio con la plantilla aprobada; si aún no lo está, con un mensaje normal con botones. */
  private async sendReminder(appt: any, template: string, params: string[], payloads: string[], fallback: string, legacy?: { name: string; buttons: boolean }): Promise<void> {
    try {
      // Plantilla aprobada: llega aunque la persona lleve más de 24 h sin escribir.
      await this.whatsapp.sendTemplateButtons(appt.tenant_id, appt.conversation_id, template, params, payloads);
      return;
    } catch (tplErr: any) {
      this.logger.warn(`plantilla ${template} no enviada (${JSON.stringify(tplErr?.response?.data ?? tplErr.message).slice(0, 160)})`);
    }
    // Instalaciones anteriores: mientras WhatsApp no apruebe la plantilla nueva, sirve la que ya tenían aprobada
    // (solo para citas en línea, porque su texto habla de la videollamada y de su enlace).
    const meta = (appt.meta ?? {}) as Record<string, any>;
    if (legacy && meta.mode !== 'in_person' && meta.meet_link) {
      try {
        const old = [params[0], params[1], meta.meet_link];
        if (legacy.buttons) await this.whatsapp.sendTemplateButtons(appt.tenant_id, appt.conversation_id, legacy.name, old, payloads);
        else await this.whatsapp.sendTemplate(appt.tenant_id, appt.conversation_id, legacy.name, old);
        return;
      } catch (oldErr: any) {
        this.logger.warn(`plantilla ${legacy.name} no enviada (${JSON.stringify(oldErr?.response?.data ?? oldErr.message).slice(0, 160)})`);
      }
    }
    // Sin plantilla aprobada solo llega a quien haya escrito en las últimas 24 h.
    await this.whatsapp.sendButtons(appt.tenant_id, appt.conversation_id, {
      bodyText: fallback,
      buttons: [{ id: payloads[0], title: 'Sí, asisto' }, { id: payloads[1], title: 'Cambiar cita' }],
    }).catch((e2: any) => this.logger.warn(`recordatorio por WhatsApp ${appt.id}: ${e2.message}`));
  }
}
