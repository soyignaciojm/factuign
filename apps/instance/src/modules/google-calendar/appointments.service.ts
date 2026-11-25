import { Injectable, Inject, Logger, forwardRef } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { GoogleCalendarService } from './google-calendar.service';
import { WhatsappInboxService } from '../whatsapp/whatsapp-inbox.service';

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
  ) {}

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
    date?: string; time?: string; subject?: string; clientName?: string;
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
    start: Date; end: Date; subject?: string; clientName?: string;
  }): Promise<void> {
    const { tenantId, conversationId } = params;
    const title = params.subject ? `Cita: ${params.subject}` : `Cita con ${params.clientName ?? 'cliente'}`;
    const eventId = await this.calendar.createEvent(tenantId, {
      start: params.start, end: params.end, summary: title,
      description: `Reservado por el agente IA de WhatsApp.${params.clientName ? ` Cliente: ${params.clientName}.` : ''}`,
    });

    const { data: appt } = await this.sb.from('appointments').insert({
      tenant_id: tenantId, client_id: params.clientId ?? null, conversation_id: conversationId,
      google_event_id: eventId, starts_at: params.start.toISOString(), ends_at: params.end.toISOString(),
      title, status: 'pending_confirmation', created_by: 'agent',
    }).select('id').single();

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
    await this.sb.from('appointments').update({ status: 'confirmed' }).eq('id', appointmentId);
    const when = await this.calendar.formatForClient(tenantId, new Date(appt.starts_at));
    await this.whatsapp.sendText(tenantId, conversationId, `¡Perfecto! Tu cita para el ${when} queda confirmada. Te enviaremos un recordatorio.`);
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

  /** Recordatorio automático 24h antes de una cita confirmada. */
  @Cron('*/15 * * * *')
  async sendReminders(): Promise<void> {
    const windowEnd = new Date(Date.now() + this.REMINDER_HOURS_BEFORE * 3_600_000);
    const { data: due } = await this.sb.from('appointments')
      .select('id, tenant_id, conversation_id, starts_at')
      .eq('status', 'confirmed').is('reminder_sent_at', null)
      .lte('starts_at', windowEnd.toISOString()).gte('starts_at', new Date().toISOString())
      .limit(50);
    if (!due?.length) return;

    for (const appt of due) {
      // claim-then-process: sólo procesa quien gane el update condicional
      const { data: claimed } = await this.sb.from('appointments')
        .update({ reminder_sent_at: new Date().toISOString() })
        .eq('id', appt.id).is('reminder_sent_at', null).select('id').maybeSingle();
      if (!claimed || !appt.conversation_id) continue;
      try {
        const when = await this.calendar.formatForClient(appt.tenant_id, new Date(appt.starts_at));
        await this.whatsapp.sendButtons(appt.tenant_id, appt.conversation_id, {
          bodyText: `Recordatorio: tienes una cita el ${when}. ¿Sigue en pie?`,
          buttons: [
            { id: `appt_confirm:${appt.id}`, title: 'Ahí estaré' },
            { id: `appt_reschedule:${appt.id}`, title: 'Cambiar' },
          ],
        });
      } catch (err: any) {
        this.logger.error(`reminder ${appt.id}: ${err.message}`);
      }
    }
  }
}
