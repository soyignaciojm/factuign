import { Injectable, Inject, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SupabaseClient } from '@supabase/supabase-js';
import { google } from 'googleapis';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { GoogleOAuthService } from '../google-calendar/google-oauth.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ReportsService } from './reports.service';
import { lookupEmail, emailPattern } from '../whatsapp/whatsapp-guard.util';
import { buildTranscript, googleProblem, meetCode, pickClient, MeetEntry, MeetParticipant } from './meet-transcripts.util';

const MEET = 'https://meet.googleapis.com/v2';
const LOOKBACK_DAYS = 3;
const MAX_FAILS = 3;
const MIN_CHARS = 200;
const MAX_CHARS = 400000;

type Problem = 'off' | 'not_connected' | 'reconnect' | 'enable_api' | 'error' | null;
interface State {
  last_sync?: string;
  problem?: Problem;
  problem_detail?: string;
  last_report?: { id: string; title: string; client: string | null; at: string };
  fails?: Record<string, { n: number; error: string; at: string; notified?: boolean }>;
  skipped?: Record<string, string>;
  /** Reuniones ya convertidas en informe (aunque luego se borre el informe, no se vuelve a crear). */
  done?: Record<string, string>;
}
export interface MeetSyncItem { conference: string; code: string | null; ended_at: string; action: 'created' | 'would_create' | 'exists' | 'waiting' | 'no_transcript' | 'too_short' | 'failed' | 'gave_up'; client?: string | null; matched_by?: string; report_id?: string; chars?: number; error?: string }

/**
 * Trae las transcripciones de Google Meet: cada 10 minutos mira las reuniones terminadas de la cuenta
 * conectada en Agenda, y de cada una que tenga transcripción crea el informe de reunión, lo asocia al
 * cliente (por la cita de factuIGN o por el correo de los asistentes) y avisa al negocio por correo.
 * Necesita el permiso `meetings.space.readonly` (volver a conectar Google) y la API de Meet activada.
 */
@Injectable()
export class MeetTranscriptsService {
  private readonly logger = new Logger(MeetTranscriptsService.name);
  private readonly file = join(process.cwd(), 'meet-transcripts.json');
  private running = false;

  constructor(
    @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient,
    private readonly oauth: GoogleOAuthService,
    private readonly reports: ReportsService,
    private readonly notifications: NotificationsService,
  ) {}

  private read(): State {
    try { return JSON.parse(readFileSync(this.file, 'utf8')) as State; } catch { return {}; }
  }
  private write(s: State) {
    try { writeFileSync(this.file, JSON.stringify(s, null, 2), { mode: 0o600 }); }
    catch (e: any) { this.logger.warn(`meet-transcripts.json: ${e.message}`); }
  }

  private off(): boolean { return String(process.env.MEET_TRANSCRIPTS ?? '').toLowerCase() === 'off'; }

  private async tenant() {
    const { data } = await this.sb.from('tenants')
      .select('id, email, primary_color, google_calendar_email, google_calendar_id, google_calendar_refresh_token').limit(1).maybeSingle();
    return data as any;
  }

  async status() {
    const s = this.read();
    const t = await this.tenant();
    const connected = !!t?.google_calendar_refresh_token;
    const problem: Problem = this.off() ? 'off' : !connected ? 'not_connected' : (s.problem ?? null);
    return {
      state: problem ?? (s.last_sync ? 'active' : 'pending'),
      detail: problem === 'error' ? (s.problem_detail ?? '') : '',
      account: t?.google_calendar_email ?? null,
      last_sync: s.last_sync ?? null,
      last_report: s.last_report ?? null,
      failed: Object.values(s.fails ?? {}).filter(f => f.n >= MAX_FAILS).length,
    };
  }

  @Cron('30 */10 * * * *')
  async cron() {
    if (this.off()) return;
    await this.sync(false).catch((e: any) => this.logger.warn(`Transcripciones de Meet: ${e.message}`));
  }

  private async all<T>(auth: any, url: string, key: string, params: Record<string, string> = {}, maxPages = 30): Promise<T[]> {
    const out: T[] = [];
    let pageToken: string | undefined;
    for (let i = 0; i < maxPages; i++) {
      const res = await auth.request({ url, params: { pageSize: '100', ...params, ...(pageToken ? { pageToken } : {}) }, timeout: 20000 });
      out.push(...((res.data?.[key] ?? []) as T[]));
      pageToken = res.data?.nextPageToken;
      if (!pageToken) break;
    }
    return out;
  }

  /** `dry`: solo mira qué haría (no crea informes ni envía correos). */
  async sync(dry: boolean): Promise<{ ok: boolean; problem: Problem; items: MeetSyncItem[] }> {
    if (this.running) return { ok: true, problem: null, items: [] };
    this.running = true;
    try {
      const t = await this.tenant();
      if (!t?.google_calendar_refresh_token) return { ok: false, problem: 'not_connected', items: [] };
      const auth = await this.oauth.getClient(t.id);
      if (!auth) return { ok: false, problem: 'not_connected', items: [] };

      const state = this.read();
      let records: any[];
      try {
        const since = new Date(Date.now() - LOOKBACK_DAYS * 86400000).toISOString();
        records = await this.all<any>(auth, `${MEET}/conferenceRecords`, 'conferenceRecords', { filter: `end_time>="${since}"` }, 5);
      } catch (e: any) {
        const problem = googleProblem(e);
        const detail = String(e?.response?.data?.error?.message ?? e?.message ?? '').slice(0, 300);
        if (state.problem !== problem) this.logger.warn(`Transcripciones de Meet: ${problem} — ${detail}`);
        if (!dry) this.write({ ...state, problem, problem_detail: detail, last_sync: new Date().toISOString() });
        return { ok: false, problem, items: [] };
      }

      const items: MeetSyncItem[] = [];
      for (const rec of records) {
        if (!rec?.name || !rec.endTime) continue;
        const item = await this.handle(auth, t, rec, state, dry).catch((e: any): MeetSyncItem => {
          const error = String(e?.response?.data?.error?.message ?? e?.message ?? e).slice(0, 300);
          return { conference: rec.name, code: null, ended_at: rec.endTime, action: 'failed', error };
        });
        if (item.action === 'failed' && !dry) await this.failed(t, state, item);
        items.push(item);
      }
      if (!dry) {
        // Lo apuntado de reuniones que ya no entran en el periodo se olvida.
        const alive = new Set(records.map(r => r.name));
        for (const k of Object.keys(state.fails ?? {})) if (!alive.has(k)) delete state.fails![k];
        for (const k of Object.keys(state.skipped ?? {})) if (!alive.has(k)) delete state.skipped![k];
        for (const k of Object.keys(state.done ?? {})) if (!alive.has(k)) delete state.done![k];
        this.write({ ...state, problem: null, problem_detail: '', last_sync: new Date().toISOString() });
      }
      return { ok: true, problem: null, items };
    } finally { this.running = false; }
  }

  private async failed(t: any, state: State, item: MeetSyncItem) {
    state.fails ??= {};
    const f = state.fails[item.conference] ?? { n: 0, error: '', at: '' };
    f.n += 1; f.error = item.error ?? ''; f.at = new Date().toISOString();
    state.fails[item.conference] = f;
    this.logger.warn(`Reunión ${item.conference}: intento ${f.n} fallido — ${f.error}`);
    if (f.n >= MAX_FAILS && !f.notified) {
      f.notified = true;
      const to = process.env.LEAD_NOTIFY_EMAIL || t.email;
      const app = process.env.APP_URL || 'https://factuign.ignaciojm.cloud';
      if (to) await this.notifications.sendMeetReportEmail({
        to, primaryColor: t.primary_color, kind: 'failed', title: `Reunión del ${this.day(item.ended_at)}`,
        client: null, summary: `No se ha podido crear el informe después de ${MAX_FAILS} intentos: ${f.error}`,
        url: `${app}/quotes/report`,
      }).catch((e: any) => this.logger.warn(`correo de fallo: ${e.message}`));
    }
  }

  private day(iso: string): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(iso));
  }

  private async handle(auth: any, t: any, rec: any, state: State, dry: boolean): Promise<MeetSyncItem> {
    const base: MeetSyncItem = { conference: rec.name, code: null, ended_at: rec.endTime, action: 'no_transcript' };

    const { data: existing } = await this.sb.from('design_reports').select('id')
      .eq('tenant_id', t.id).eq('full_analysis->meet->>conference', rec.name).limit(1);
    if (existing?.length) return { ...base, action: 'exists', report_id: (existing[0] as any).id };
    if (state.done?.[rec.name]) return { ...base, action: 'exists', report_id: state.done[rec.name] };
    if (state.skipped?.[rec.name]) return { ...base, action: 'too_short' };
    if ((state.fails?.[rec.name]?.n ?? 0) >= MAX_FAILS) return { ...base, action: 'gave_up', error: state.fails![rec.name].error };

    const transcripts = await this.all<any>(auth, `${MEET}/${rec.name}/transcripts`, 'transcripts', {}, 2);
    if (!transcripts.length) return base;
    // Google tarda unos minutos en cerrar la transcripción: hasta entonces se espera a la siguiente pasada.
    if (transcripts.some(x => x.state !== 'FILE_GENERATED')) return { ...base, action: 'waiting' };

    const participants = await this.all<MeetParticipant>(auth, `${MEET}/${rec.name}/participants`, 'participants', {}, 5);
    const entries: MeetEntry[] = [];
    for (const tr of transcripts) entries.push(...await this.all<MeetEntry>(auth, `${MEET}/${tr.name}/entries`, 'transcriptEntries'));
    let text = buildTranscript(entries, participants);
    if (text.length < MIN_CHARS) {
      if (!dry) { state.skipped ??= {}; state.skipped[rec.name] = new Date().toISOString(); }
      return { ...base, action: 'too_short', chars: text.length };
    }
    if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS);

    // Código de la reunión (para casarla con la cita o con el evento del calendario).
    let code: string | null = null;
    try {
      const sp = await auth.request({ url: `${MEET}/${rec.space}`, timeout: 15000 });
      code = meetCode(sp.data?.meetingCode) ?? meetCode(sp.data?.meetingUri);
    } catch (e: any) { this.logger.warn(`Reunión ${rec.name}: sin código (${e.message})`); }

    const match = await this.findClient(auth, t, code, rec);
    if (dry) return { ...base, code, action: 'would_create', client: match.name, matched_by: match.by, chars: text.length };

    const created: any = await this.reports.createMeetingReport(t.id, {
      transcription: text, client_id: match.id ?? undefined, meeting_date: this.day(rec.startTime ?? rec.endTime),
    });
    state.done ??= {}; state.done[rec.name] = created.id;
    this.write(state);
    const meet = { conference: rec.name, code, started_at: rec.startTime ?? null, ended_at: rec.endTime, auto: true, matched_by: match.by };
    // Se relee antes de escribir: la agenda puede haber añadido sus eventos al informe.
    const { data: fresh } = await this.sb.from('design_reports').select('full_analysis').eq('id', created.id).maybeSingle();
    await this.sb.from('design_reports')
      .update({ full_analysis: { ...((fresh as any)?.full_analysis ?? created.full_analysis), meet } }).eq('id', created.id).eq('tenant_id', t.id);

    const title = String(created.full_analysis?.title ?? 'Informe de reunión');
    state.last_report = { id: created.id, title, client: match.name, at: new Date().toISOString() };
    if (state.fails) delete state.fails[rec.name];
    this.logger.log(`Informe ${created.id} creado desde Meet (${rec.name}); cliente: ${match.by}`);

    const to = process.env.LEAD_NOTIFY_EMAIL || t.email;
    const app = process.env.APP_URL || 'https://factuign.ignaciojm.cloud';
    if (to) await this.notifications.sendMeetReportEmail({
      to, primaryColor: t.primary_color, kind: 'ready', title, client: match.name,
      summary: String(created.full_analysis?.summary ?? ''), url: `${app}/quotes/report/${created.id}`,
    }).catch((e: any) => this.logger.warn(`correo del informe ${created.id}: ${e.message}`));

    return { ...base, code, action: 'created', client: match.name, matched_by: match.by, report_id: created.id, chars: text.length };
  }

  /** Cliente de la reunión: 1) cita de factuIGN con ese enlace; 2) correo de un asistente del evento. Nunca por el nombre. */
  private async findClient(auth: any, t: any, code: string | null, rec: any): Promise<{ id: string | null; name: string | null; by: 'appointment' | 'attendee' | 'none' }> {
    const none = { id: null, name: null, by: 'none' as const };
    if (!code) return none;
    const named = async (id: string, by: 'appointment' | 'attendee') => {
      const { data } = await this.sb.from('clients').select('id, name').eq('id', id).eq('tenant_id', t.id).maybeSingle();
      return data ? { id: (data as any).id as string, name: (data as any).name as string, by } : none;
    };
    const when = Date.parse(rec.startTime ?? rec.endTime);

    // 1) Citas reservadas desde factuIGN (el enlace de Meet está en `meta.meet_link`).
    const { data: appts } = await this.sb.from('appointments')
      .select('client_id, conversation_id, meta, starts_at').eq('tenant_id', t.id)
      .gte('starts_at', new Date(when - 30 * 86400000).toISOString()).lte('starts_at', new Date(when + 2 * 86400000).toISOString());
    const mine = ((appts ?? []) as any[]).filter(a => meetCode(a.meta?.meet_link) === code);
    if (mine.length) {
      const ids: Array<string | null> = [];
      for (const a of mine) {
        if (a.client_id) { ids.push(a.client_id); continue; }
        if (!a.conversation_id) continue;
        const { data: conv } = await this.sb.from('whatsapp_conversations').select('client_id').eq('id', a.conversation_id).maybeSingle();
        ids.push((conv as any)?.client_id ?? null);
      }
      const id = pickClient(ids);
      if (id) return named(id, 'appointment');
    }

    // 2) Evento del calendario con ese enlace: se busca a los asistentes entre los clientes por su correo.
    try {
      const cal = google.calendar({ version: 'v3', auth });
      const res = await cal.events.list({
        calendarId: t.google_calendar_id || 'primary', singleEvents: true, maxResults: 250,
        timeMin: new Date(when - 86400000).toISOString(), timeMax: new Date(when + 86400000).toISOString(),
      });
      const own = String(t.google_calendar_email ?? '').toLowerCase();
      const emails = new Set<string>();
      for (const ev of res.data.items ?? []) {
        const links = [ev.hangoutLink, ...(ev.conferenceData?.entryPoints ?? []).map(p => p.uri)];
        if (!links.some(l => meetCode(l) === code)) continue;
        for (const a of ev.attendees ?? []) {
          const e = lookupEmail(a.email ?? '');
          if (e && e !== own && !a.resource) emails.add(e);
        }
      }
      const ids: string[] = [];
      for (const e of emails) {
        const p = emailPattern(e);
        const { data } = await this.sb.from('clients').select('id').eq('tenant_id', t.id)
          .or(`email.ilike.${p},contact_email.ilike.${p},billing_email.ilike.${p}`).limit(3);
        for (const c of (data ?? []) as any[]) ids.push(c.id);
      }
      const id = pickClient(ids);
      if (id) return named(id, 'attendee');
    } catch (e: any) { this.logger.warn(`Reunión ${rec.name}: no se pudo leer el calendario (${e.message})`); }
    return none;
  }
}
