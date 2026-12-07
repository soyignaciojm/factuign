"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DashboardService = void 0;
const common_1 = require("@nestjs/common");
const supabase_js_1 = require("@supabase/supabase-js");
const supabase_provider_1 = require("../../config/supabase.provider");
let DashboardService = class DashboardService {
    sb;
    constructor(sb) {
        this.sb = sb;
    }
    async overview(tenantId) {
        const now = new Date();
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
        const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59).toISOString();
        const [paidRes, pendingRes, overdueRes, thisMonthRes, totalRes] = await Promise.all([
            this.sb.from('invoices').select('total').eq('tenant_id', tenantId).eq('type', 'invoice').eq('status', 'paid'),
            this.sb.from('invoices').select('id', { count: 'exact' }).eq('tenant_id', tenantId).eq('type', 'invoice').eq('status', 'sent'),
            this.sb.from('invoices').select('id', { count: 'exact' }).eq('tenant_id', tenantId).eq('type', 'invoice').eq('status', 'overdue'),
            this.sb.from('invoices').select('total').eq('tenant_id', tenantId).eq('type', 'invoice').eq('status', 'paid').gte('paid_at', monthStart).lte('paid_at', monthEnd),
            this.sb.from('invoices').select('id', { count: 'exact' }).eq('tenant_id', tenantId).eq('type', 'invoice'),
        ]);
        const revenue_received = (paidRes.data ?? []).reduce((a, i) => a + (i.total ?? 0), 0);
        const revenue_this_month = (thisMonthRes.data ?? []).reduce((a, i) => a + (i.total ?? 0), 0);
        const invoices_total = totalRes.count ?? 0;
        const invoices_paid = paidRes.data?.length ?? 0;
        return {
            revenue_this_month: +revenue_this_month.toFixed(2),
            revenue_received: +revenue_received.toFixed(2),
            invoices_pending: pendingRes.count ?? 0,
            invoices_overdue: overdueRes.count ?? 0,
            invoices_total,
            conversion_rate: invoices_total > 0 ? +((invoices_paid / invoices_total) * 100).toFixed(1) : 0,
        };
    }
    async revenue(tenantId) {
        const now = new Date();
        const months = Array.from({ length: now.getMonth() + 1 }, (_, i) => {
            const d = new Date(now.getFullYear(), i, 1);
            return { year: d.getFullYear(), month: d.getMonth() + 1, label: d.toLocaleString('es-ES', { month: 'short' }) };
        });
        const result = await Promise.all(months.map(async ({ year, month, label }) => {
            const from = new Date(year, month - 1, 1).toISOString();
            const to = new Date(year, month, 0, 23, 59, 59).toISOString();
            const { data } = await this.sb.from('invoices').select('total')
                .eq('tenant_id', tenantId).eq('type', 'invoice').eq('status', 'paid')
                .gte('paid_at', from).lte('paid_at', to);
            const amount = (data ?? []).reduce((a, i) => a + (i.total ?? 0), 0);
            return { month: label, amount: +amount.toFixed(2) };
        }));
        return result;
    }
    async agenda(tenantId) {
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
        const daysTo = (iso) => Math.round((Date.parse(iso.slice(0, 10)) - Date.parse(today)) / 86400000);
        const isIso = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v);
        const HORIZON = 30;
        const [{ data: projects }, { data: reports }] = await Promise.all([
            this.sb.from('projects').select('*, client:clients(id, name)').eq('tenant_id', tenantId).in('status', ['draft', 'active']),
            this.sb.from('design_reports').select('id, client_id, full_analysis, created_at, client:clients(id, name)').eq('tenant_id', tenantId)
                .order('created_at', { ascending: false }).limit(60),
        ]);
        const items = [];
        const undated = [];
        const open = (projects ?? []).map(p => {
            const sections = Array.isArray(p.sections) ? p.sections : [];
            const done = sections.filter(s => ['completed', 'done'].includes(s.status)).length;
            const next = sections
                .filter(s => isIso(s.due_date) && !['completed', 'done', 'cancelled'].includes(s.status) && daysTo(s.due_date) >= 0)
                .sort((a, b) => `${a.due_date}${a.start_time ?? ''}`.localeCompare(`${b.due_date}${b.start_time ?? ''}`))[0];
            if (isIso(p.end_date) && daysTo(p.end_date) <= HORIZON) {
                items.push({ kind: 'delivery', date: p.end_date.slice(0, 10), days: daysTo(p.end_date), time: '', title: 'Entrega del proyecto', context: p.name, client: p.client?.name ?? '', link: `/projects/${p.id}` });
            }
            for (const s of sections) {
                if (!isIso(s.due_date) || ['completed', 'done', 'cancelled'].includes(s.status))
                    continue;
                const d = daysTo(s.due_date);
                if (d > HORIZON)
                    continue;
                items.push({
                    kind: 'session', date: s.due_date.slice(0, 10), days: d,
                    time: s.start_time ? `${String(s.start_time).slice(0, 5)}${s.end_time ? `–${String(s.end_time).slice(0, 5)}` : ''}` : '',
                    title: s.name, context: p.name, client: p.client?.name ?? '', link: `/projects/${p.id}`,
                });
            }
            return {
                id: p.id, name: p.name, status: p.status, client: p.client?.name ?? '',
                start_date: p.start_date ?? null, end_date: p.end_date ?? null,
                days_left: isIso(p.end_date) ? daysTo(p.end_date) : null,
                sections_total: sections.length, sections_done: done,
                next: next ? { name: next.name, date: next.due_date.slice(0, 10), time: next.start_time ? String(next.start_time).slice(0, 5) : '' } : null,
            };
        });
        for (const r of (reports ?? [])) {
            const a = r.full_analysis;
            if (a?.kind !== 'meeting')
                continue;
            const client = r.client?.name ?? '';
            for (const d of a.next_dates ?? []) {
                if (!isIso(d.date))
                    continue;
                const n = daysTo(d.date);
                if (n < 0 || n > HORIZON)
                    continue;
                const time = /\d{2}:\d{2}/.exec(String(d.date).slice(10))?.[0] ?? '';
                items.push({ kind: 'meeting_date', date: d.date.slice(0, 10), days: n, time, title: d.what, context: `${a.title}${d.who ? ` · ${d.who}` : ''}`, client, link: `/quotes/report/${r.id}` });
            }
            (a.responsibilities ?? []).forEach((p, pi) => (p.tasks ?? []).forEach((t, ti) => {
                if (t.done)
                    return;
                const ref = { type: 'report', report_id: r.id, p: pi, t: ti };
                const context = `${p.participant} · ${a.title}`;
                if (!isIso(t.due)) {
                    undated.push({ title: t.task, context, client, link: `/quotes/report/${r.id}`, ref });
                    return;
                }
                const n = daysTo(t.due);
                if (n < -60 || n > HORIZON)
                    return;
                items.push({ kind: 'task', date: t.due.slice(0, 10), days: n, time: '', title: t.task, context, client, link: `/quotes/report/${r.id}`, ref });
            }));
        }
        const { data: loose, error: looseErr } = await this.sb.from('tasks')
            .select('id, title, due_date, due_time, client:clients(name), project:projects(name)')
            .eq('tenant_id', tenantId).is('done_at', null);
        for (const t of (looseErr ? [] : loose ?? [])) {
            const ref = { type: 'task', id: t.id };
            const context = t.project?.name ?? 'Tarea propia';
            const client = t.client?.name ?? '';
            if (!isIso(t.due_date)) {
                undated.push({ title: t.title, context, client, link: '', ref });
                continue;
            }
            const n = daysTo(t.due_date);
            if (n > HORIZON)
                continue;
            items.push({ kind: 'task', date: t.due_date.slice(0, 10), days: n, time: t.due_time ? String(t.due_time).slice(0, 5) : '', title: t.title, context, client, link: '', ref });
        }
        const { data: calls, error: callsErr } = await this.sb.from('appointments')
            .select('id, starts_at, status, conversation_id, client_id, meta, client:clients(name)')
            .eq('tenant_id', tenantId).in('status', ['confirmed', 'pending_confirmation'])
            .gte('starts_at', new Date(Date.now() - 12 * 3600000).toISOString()).order('starts_at', { ascending: true }).limit(50);
        for (const c of (callsErr ? [] : calls ?? [])) {
            const when = new Date(c.starts_at);
            const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(when);
            const n = daysTo(date);
            if (n < 0 || n > HORIZON)
                continue;
            const who = c.client?.name || c.meta?.name || '';
            items.push({
                kind: 'call', date, days: n,
                time: new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false }).format(when),
                title: c.meta?.subject ? `Cita: ${c.meta.subject}` : 'Cita',
                context: c.status === 'confirmed' ? 'Confirmada' : 'Pendiente de que la confirme',
                client: who, link: c.conversation_id ? `/whatsapp?conv=${c.conversation_id}` : '',
            });
        }
        items.sort((x, y) => x.date.localeCompare(y.date) || (x.time || '99').localeCompare(y.time || '99'));
        open.sort((x, y) => (x.days_left ?? 9999) - (y.days_left ?? 9999));
        return {
            today,
            projects: open,
            overdue: items.filter(i => i.days < 0),
            upcoming: items.filter(i => i.days >= 0),
            undated: undated.slice(0, 15),
            tasks_ready: !looseErr,
            counts: { active: open.filter(p => p.status === 'active').length, draft: open.filter(p => p.status === 'draft').length },
        };
    }
    async whatsappAlerts(tenantId) {
        const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
        const [{ data: convs }, { data: msgs }, { data: leads }] = await Promise.all([
            this.sb.from('whatsapp_conversations')
                .select('*, client:clients(id, name)')
                .eq('tenant_id', tenantId).order('last_message_at', { ascending: false }).limit(200),
            this.sb.from('whatsapp_messages')
                .select('conversation_id, direction, status, content, created_at, is_ai')
                .eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(800),
            this.sb.from('clients').select('id, name, custom_data, created_at, notes')
                .eq('tenant_id', tenantId).gte('created_at', weekAgo).ilike('notes', '%agente IA de WhatsApp%').order('created_at', { ascending: false }),
        ]);
        const last = new Map();
        const failed = [];
        for (const m of (msgs ?? [])) {
            if (!last.has(m.conversation_id))
                last.set(m.conversation_id, m);
            if (m.direction === 'outbound' && m.status === 'failed' && m.created_at >= weekAgo)
                failed.push(m);
        }
        const alerts = [];
        const seen = new Set();
        const who = (c) => c.client?.name || c.contact_data?.name || c.phone;
        const link = (c) => `/whatsapp?conv=${c.id}`;
        const push = (a) => { const k = `${a.kind}:${a.conversation_id}`; if (!seen.has(k)) {
            seen.add(k);
            alerts.push(a);
        } };
        const byId = new Map((convs ?? []).map(c => [c.id, c]));
        const lastManual = new Map();
        for (const m of (msgs ?? [])) {
            if (m.direction === 'outbound' && !m.is_ai && !lastManual.has(m.conversation_id))
                lastManual.set(m.conversation_id, m.created_at);
        }
        for (const c of (convs ?? [])) {
            const cr = c.contact_data?._call_request;
            if (cr && !cr.done_at) {
                push({ kind: 'call', conversation_id: c.id, who: `${c.client?.name || cr.name || c.contact_data?.name || c.phone} · ${cr.phone || c.phone}`,
                    text: [cr.about, cr.when ? `Llamar: ${cr.when}` : '', cr.company].filter(Boolean).join(' · '), at: cr.at, link: link(c) });
            }
            const lm = last.get(c.id);
            const handoffAt = c.contact_data?._handoff_at;
            const pendingHandoff = !!handoffAt && handoffAt >= weekAgo && (lastManual.get(c.id) ?? '') < handoffAt;
            const waiting = lm?.direction === 'inbound' && Date.now() - Date.parse(lm.created_at) > 5 * 60000;
            const recent = (c.last_message_at ?? '') >= weekAgo;
            if (pendingHandoff) {
                push({ kind: 'handoff', conversation_id: c.id, who: who(c), text: c.contact_data?._handoff_msg ?? c.last_message ?? '', at: handoffAt, link: link(c) });
            }
            else if (c.ai_autoreply_disabled && (waiting || recent)) {
                push({ kind: 'handoff', conversation_id: c.id, who: who(c), text: c.last_message ?? '', at: c.last_message_at, link: link(c) });
            }
            else if (waiting && recent) {
                push({ kind: 'unanswered', conversation_id: c.id, who: who(c), text: lm.content ?? c.last_message ?? '', at: lm.created_at, link: link(c) });
            }
            else if ((c.unread_count ?? 0) > 0 && recent) {
                push({ kind: 'unread', conversation_id: c.id, who: who(c), text: c.last_message ?? '', at: c.last_message_at, link: link(c) });
            }
            if (!c.client_id && recent && [...last.values()].length && (msgs ?? []).some((m) => m.conversation_id === c.id && m.direction === 'inbound')) {
                push({ kind: 'no_data', conversation_id: c.id, who: c.contact_data?.name ? `${c.contact_data.name} (${c.phone})` : c.phone, text: c.last_message ?? '', at: c.last_message_at, link: link(c) });
            }
        }
        for (const m of failed) {
            const c = byId.get(m.conversation_id);
            if (c)
                push({ kind: 'failed', conversation_id: c.id, who: who(c), text: m.content ?? '', at: m.created_at, link: link(c) });
        }
        for (const l of (leads ?? [])) {
            const c = (convs ?? []).find(x => x.client_id === l.id);
            alerts.push({
                kind: 'lead', conversation_id: c?.id ?? null, who: l.name,
                text: [l.custom_data?.origen ? `Origen: ${l.custom_data.origen}` : null, String(l.notes ?? '').split('\n')[0].replace(/^Lead capturado por el agente IA de WhatsApp( — asunto: )?/, '').replace(/\.$/, '') || null].filter(Boolean).join(' · '),
                at: l.created_at, link: c ? `/whatsapp?conv=${c.id}` : `/clients/${l.id}`,
            });
        }
        const order = { call: 0, handoff: 1, failed: 2, unanswered: 3, unread: 4, lead: 5, no_data: 6 };
        alerts.sort((a, b) => order[a.kind] - order[b.kind] || String(b.at).localeCompare(String(a.at)));
        const count = (k) => alerts.filter(a => a.kind === k).length;
        return {
            alerts,
            summary: { calls: count('call'), needs_you: count('handoff') + count('unanswered') + count('failed'), unread: count('unread'), leads_week: count('lead'), no_data: count('no_data') },
        };
    }
};
exports.DashboardService = DashboardService;
exports.DashboardService = DashboardService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __metadata("design:paramtypes", [supabase_js_1.SupabaseClient])
], DashboardService);
//# sourceMappingURL=dashboard.service.js.map