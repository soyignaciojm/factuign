import { Injectable, Inject, Logger, forwardRef } from '@nestjs/common';
import { LicenseService } from '../license/license.service';
import { Cron } from '@nestjs/schedule';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { GoogleCalendarService } from './google-calendar.service';
import { WhatsappInboxService } from '../whatsapp/whatsapp-inbox.service';
import { YCloudProviderService } from '../whatsapp/ycloud-provider.service';
import { NotificationsService } from '../notifications/notifications.service';

/** Plantilla de WhatsApp para el recordatorio de 1 hora antes (hay que tenerla aprobada en YCloud/Meta). */
export const CALL_REMINDER_TEMPLATE = {
  name: 'recordatorio_videollamada',
  language: 'es_ES',
  category: 'UTILITY',
  bodyText: 'Hola {{1}}, te recuerdo que hoy a las {{2}} tenemos la videollamada. Este es el enlace para conectarte: {{3}} Nos vemos en un rato.',
  example: ['Laura', '10:00', 'https://meet.google.com/abc-defg-hij'],
};

/** Plantilla del recordatorio del día antes, con dos botones de respuesta rápida. */
export const CALL_DAYBEFORE_TEMPLATE = {
  name: 'recordatorio_videollamada_vispera',
  language: 'es_ES',
  category: 'UTILITY',
  bodyText: 'Hola {{1}}, te recuerdo que tenemos la videollamada el {{2}}. Este es el enlace para conectarte: {{3}} ¿Sigue en pie?',
  example: ['Laura', 'lunes, 30 de noviembre, 10:00', 'https://meet.google.com/abc-defg-hij'],
  buttons: ['Ahí estaré', 'Cambiar'],
};

/**
 * Orquesta la reserva de citas por el agente IA: crea el evento en Google Calendar,
 * registra la cita en `appointments`, y gestiona confirmación/cambio vía botones de WhatsApp.
 * Recordatorio automático antes de la cita con un @Cron.
 */
@Injectable()
export class AppointmentsService {
  private readonly logger = new Logger(AppointmentsService.name);
  private readonly REMINDER_HOURS_BEFORE = 24;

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

  /** Crea en YCloud la plantilla del recordatorio de 1 hora (queda pendiente de que WhatsApp la apruebe). */
  async ensureReminderTemplate(): Promise<{ ok: boolean; status?: string; error?: string }> {
    try {
      const all = await this.ycloud.listTemplates() as any[];
      const out: Record<string, string> = {};
      for (const t of [CALL_REMINDER_TEMPLATE, CALL_DAYBEFORE_TEMPLATE] as any[]) {
        const existing = all.find(x => x.name === t.name);
        if (existing) { out[t.name] = existing.status; continue; }
        const components: any[] = [{ type: 'BODY', text: t.bodyText, example: { body_text: [t.example] } }];
        if (t.buttons) components.push({ type: 'BUTTONS', buttons: t.buttons.map((text: string) => ({ type: 'QUICK_REPLY', text })) });
        const created: any = await this.ycloud.createTemplate({ name: t.name, category: t.category, language: t.language, components });
        out[t.name] = created?.status ?? 'PENDING';
      }
      return { ok: true, status: JSON.stringify(out) };
    } catch (e: any) {
      return { ok: false, error: JSON.stringify(e?.response?.data ?? e?.message).slice(0, 300) };
    }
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
    details?: Record<string, unknown>;
  }): Promise<{ handled: boolean; reply?: string }> {
    const { tenantId, conversationId } = params;
    const minutes = await this.slotMinutes(tenantId);

    const preferred = params.date && params.time
      ? await this.calendar.resolveWallTime(tenantId, params.date, params.time)
      : null;
    if (preferred && preferred.getTime() > Date.now()) {
      const end = new Date(preferred.getTime() + minutes * 60_000);
      if (await this.calendar.isFree(tenantId, preferred, end)) {
        await this.createAndAskConfirmation({ ...params, start: preferred, end });
        return { handled: true };
      }
    }

    // No hay hora válida/libre: ofrecer huecos. Usa el día pedido o el día siguiente.
    const dateStr = params.date || new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(new Date(Date.now() + 86_400_000));
    const slots = await this.calendar.findSlots(tenantId, dateStr, 6);
    if (slots.length === 0) {
      return { handled: false, reply: 'Ahora mismo no tengo huecos disponibles ese día. ¿Te viene bien otro día?' };
    }
    const rows = await Promise.all(slots.map(async (s, i) => ({
      id: `appt_slot:${s.start.toISOString()}`,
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
    start: Date; end: Date; subject?: string; clientName?: string; clientEmail?: string; details?: Record<string, unknown>;
  }): Promise<void> {
    const { tenantId, conversationId } = params;
    const title = params.subject ? `Videollamada: ${params.subject}` : `Videollamada con ${params.clientName ?? 'cliente'}`;
    // Si no se pasaron, nombre y email salen de la ficha del cliente o de lo captado en la conversación.
    let name = params.clientName ?? '';
    // El modelo a veces rellena el email con texto («ya lo tenemos»): solo vale si es una dirección de verdad.
    let email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(params.clientEmail ?? '').trim()) ? String(params.clientEmail).trim() : '';
    if (!name || !email) {
      const { data: conv } = await this.sb.from('whatsapp_conversations').select('contact_data, client:clients(name, email)').eq('id', conversationId).maybeSingle();
      name = name || (conv as any)?.client?.name || (conv as any)?.contact_data?.name || '';
      email = email || (conv as any)?.client?.email || (conv as any)?.contact_data?.email || '';
    }
    const event = await this.calendar.createMeetEvent(tenantId, {
      start: params.start, end: params.end, summary: title,
      description: `Reservado por el agente IA de WhatsApp.${name ? ` Cliente: ${name}.` : ''}${email ? ` Email: ${email}.` : ''}`,
    });
    const eventId = event?.id ?? null;

    const { data: appt } = await this.sb.from('appointments').insert({
      tenant_id: tenantId, client_id: params.clientId ?? null, conversation_id: conversationId,
      google_event_id: eventId, starts_at: params.start.toISOString(), ends_at: params.end.toISOString(),
      title, status: 'pending_confirmation', created_by: 'agent',
      ...((await this.hasMeta()) ? { meta: { meet_link: event?.meetLink ?? null, email, name, subject: params.subject ?? '', details: params.details ?? null } } : {}),
    }).select('id').single();

    // Ficha previa de la reunión (motivo, para cuántos, presupuesto…): se prepara aparte, sin frenar la reserva.
    if (appt?.id) this.refreshBrief(tenantId, appt.id).catch((e: any) => this.logger.warn(`resumen de la cita ${appt.id}: ${e.message}`));

    const when = await this.calendar.formatForClient(tenantId, params.start);
    await this.whatsapp.sendButtons(tenantId, conversationId, {
      bodyText: `Te propongo una cita para el ${when}. ¿La confirmas?`,
      buttons: [
        { id: `appt_confirm:${appt?.id}`, title: 'Confirmar' },
        { id: `appt_reschedule:${appt?.id}`, title: 'Cambiar' },
      ],
    });
  }

  /** El cliente eligió un hueco de la lista (reply_id `appt_slot:<iso>`). */
  async handleSlotChoice(tenantId: string, conversationId: string, clientId: string | null, iso: string): Promise<void> {
    const minutes = await this.slotMinutes(tenantId);
    const start = new Date(iso);
    if (isNaN(start.getTime())) return;
    const end = new Date(start.getTime() + minutes * 60_000);
    if (!(await this.calendar.isFree(tenantId, start, end))) {
      await this.whatsapp.sendText(tenantId, conversationId, 'Vaya, ese hueco se acaba de ocupar. ¿Probamos con otro?');
      return;
    }
    await this.createAndAskConfirmation({ tenantId, conversationId, clientId, start, end });
  }

  /** Botón Confirmar. */
  async confirm(tenantId: string, conversationId: string, appointmentId: string): Promise<void> {
    const { data: appt } = await this.sb.from('appointments')
      .select('*').eq('id', appointmentId).eq('tenant_id', tenantId).single();
    if (!appt) return;
    const wasConfirmed = appt.status === 'confirmed';
    await this.sb.from('appointments').update({ status: 'confirmed' }).eq('id', appointmentId);
    const when = await this.calendar.formatForClient(tenantId, new Date(appt.starts_at));
    const meta = (appt.meta ?? {}) as Record<string, any>;
    const link = meta.meet_link ? `\nEste es el enlace para conectarte:\n${meta.meet_link}` : '';
    if (wasConfirmed) {
      // Respuesta al recordatorio («Ahí estaré»): no se repite la confirmación ni el correo.
      await this.whatsapp.sendText(tenantId, conversationId, `¡Genial, nos vemos el ${when}!${link}`);
      return;
    }
    this.refreshBrief(tenantId, appt.id).catch(() => undefined);
    const mail = meta.email ? ' Te acabo de enviar el enlace también por correo.' : '';
    await this.whatsapp.sendText(tenantId, conversationId, `¡Perfecto! La videollamada del ${when} queda confirmada.${link}\n${mail}`.replace(/\n +/g, '\n'));
    if (meta.email && !meta.confirm_email_at) {
      const r = await this.sendCallEmail(tenantId, 'confirm', appt, when);
      if (r) await this.patchMeta(appointmentId, meta, { confirm_email_at: new Date().toISOString() });
    }
  }

  /** Botón Cambiar: cancela la cita actual y ofrece nuevos huecos. */
  async startReschedule(tenantId: string, conversationId: string, clientId: string | null, appointmentId: string): Promise<void> {
    const { data: appt } = await this.sb.from('appointments')
      .select('*').eq('id', appointmentId).eq('tenant_id', tenantId).single();
    if (appt) {
      if (appt.google_event_id) await this.calendar.deleteEvent(tenantId, appt.google_event_id);
      await this.sb.from('appointments').update({ status: 'rescheduled' }).eq('id', appointmentId);
    }
    const dateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(new Date(Date.now() + 86_400_000));
    const slots = await this.calendar.findSlots(tenantId, dateStr, 6);
    if (slots.length === 0) {
      await this.whatsapp.sendText(tenantId, conversationId, 'Sin problema. ¿Qué día te vendría mejor?');
      return;
    }
    const rows = await Promise.all(slots.map(async (s) => ({
      id: `appt_slot:${s.start.toISOString()}`,
      title: (await this.calendar.formatForClient(tenantId, s.start)).slice(0, 24),
    })));
    await this.whatsapp.sendList(tenantId, conversationId, {
      bodyText: 'Claro, elige un nuevo horario:',
      buttonLabel: 'Ver horarios',
      sections: [{ title: 'Huecos', rows: rows.slice(0, 10) }],
    });
  }

  /** Correo al cliente con el enlace de Meet: confirmación, víspera o una hora antes. */
  private async sendCallEmail(tenantId: string, kind: 'confirm' | 'day_before' | 'hour_before', appt: any, when: string): Promise<boolean> {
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
    });
  }

  /**
   * Recordatorios de las videollamadas confirmadas, siempre con el enlace:
   *  - el día antes (24 h): WhatsApp con botones + correo;
   *  - una hora antes: correo + plantilla de WhatsApp (o mensaje normal si la plantilla aún no está aprobada).
   */
  @Cron('*/5 * * * *')
  async sendReminders(): Promise<void> {
    if (LicenseService.blocked()) return;
    const now = Date.now();
    const { data: due } = await this.sb.from('appointments')
      .select('*').eq('status', 'confirmed')
      .lte('starts_at', new Date(now + this.REMINDER_HOURS_BEFORE * 3_600_000).toISOString())
      .gte('starts_at', new Date(now).toISOString())
      .limit(50);
    if (!due?.length) return;

    for (const appt of due as any[]) {
      const meta = (appt.meta ?? {}) as Record<string, any>;
      const minutesLeft = (Date.parse(appt.starts_at) - now) / 60000;
      const when = await this.calendar.formatForClient(appt.tenant_id, new Date(appt.starts_at));
      const link = meta.meet_link ? `\nEnlace para conectarte:\n${meta.meet_link}` : '';

      // ── Día antes (solo si aún falta más de 2 h: si se reservó para hoy mismo, basta el aviso de 1 h) ──
      if (!appt.reminder_sent_at && minutesLeft > 120) {
        const { data: claimed } = await this.sb.from('appointments')
          .update({ reminder_sent_at: new Date().toISOString() })
          .eq('id', appt.id).is('reminder_sent_at', null).select('id').maybeSingle();
        if (claimed) {
          try {
            if (appt.conversation_id) {
              try {
                // Plantilla aprobada: llega aunque el cliente lleve más de 24 h sin escribir.
                await this.whatsapp.sendTemplateButtons(appt.tenant_id, appt.conversation_id, CALL_DAYBEFORE_TEMPLATE.name,
                  [this.firstName(meta.name) || 'hola', when, meta.meet_link || 'el enlace que te envié por correo'],
                  [`appt_confirm:${appt.id}`, `appt_reschedule:${appt.id}`]);
              } catch (tplErr: any) {
                this.logger.warn(`plantilla ${CALL_DAYBEFORE_TEMPLATE.name} no enviada (${JSON.stringify(tplErr?.response?.data ?? tplErr.message).slice(0, 160)}); se intenta mensaje con botones`);
                await this.whatsapp.sendButtons(appt.tenant_id, appt.conversation_id, {
                  bodyText: `Te recuerdo que tenemos la videollamada el ${when}. ¿Sigue en pie?${link}`,
                  buttons: [
                    { id: `appt_confirm:${appt.id}`, title: 'Ahí estaré' },
                    { id: `appt_reschedule:${appt.id}`, title: 'Cambiar' },
                  ],
                });
              }
            }
          } catch (err: any) { this.logger.warn(`recordatorio víspera por WhatsApp ${appt.id}: ${err.message}`); }
          await this.sendCallEmail(appt.tenant_id, 'day_before', appt, when).catch((err: any) => this.logger.error(`correo víspera ${appt.id}: ${err.message}`));
        }
      }

      // ── Una hora antes ──
      if (minutesLeft <= 60 && !meta.hour_reminder_at && (await this.hasMeta())) {
        // Se marca antes de enviar: si dos ejecuciones coinciden, solo una gana.
        const { data: fresh } = await this.sb.from('appointments').select('meta').eq('id', appt.id).single();
        if ((fresh as any)?.meta?.hour_reminder_at) continue;
        await this.patchMeta(appt.id, (fresh as any)?.meta ?? meta, { hour_reminder_at: new Date().toISOString() });

        await this.sendCallEmail(appt.tenant_id, 'hour_before', appt, when).catch((err: any) => this.logger.error(`correo 1 h ${appt.id}: ${err.message}`));
        if (appt.conversation_id) {
          const hour = new Intl.DateTimeFormat('es-ES', { timeZone: await this.calendar.timezone(appt.tenant_id), hour: '2-digit', minute: '2-digit' }).format(new Date(appt.starts_at));
          try {
            // Fuera de la ventana de 24 h de WhatsApp solo se puede escribir con una plantilla aprobada.
            await this.whatsapp.sendTemplate(appt.tenant_id, appt.conversation_id, CALL_REMINDER_TEMPLATE.name,
              [this.firstName(meta.name) || 'hola', hour, meta.meet_link || 'el enlace que te envié por correo']);
          } catch (err: any) {
            this.logger.warn(`plantilla ${CALL_REMINDER_TEMPLATE.name} no enviada (${JSON.stringify(err?.response?.data ?? err.message).slice(0, 160)}); se intenta mensaje normal`);
            await this.whatsapp.sendText(appt.tenant_id, appt.conversation_id, `Te recuerdo que en una hora (${hour}) tenemos la videollamada.${link}`)
              .catch((e2: any) => this.logger.warn(`recordatorio 1 h por WhatsApp ${appt.id}: ${e2.message}`));
          }
        }
      }
    }
  }
}
