"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ANALYSIS_SCHEMA = exports.normalizeCurrency = exports.GOAL_LABELS = exports.ANALYSIS_MODEL = exports.MIN_PEOPLE_FOR_ANALYSIS = void 0;
exports.toAmount = toAmount;
exports.parseAmount = parseAmount;
exports.normalizeGoal = normalizeGoal;
exports.costOf = costOf;
exports.spentForBudget = spentForBudget;
exports.computeResults = computeResults;
exports.waitLabel = waitLabel;
exports.stepStats = stepStats;
exports.analysisInput = analysisInput;
exports.cleanAnalysis = cleanAnalysis;
exports.MIN_PEOPLE_FOR_ANALYSIS = 50;
exports.ANALYSIS_MODEL = 'gpt-4o-mini';
exports.GOAL_LABELS = { purchase: 'Compra', booking: 'Reserva de cita', reply: 'Respuesta', manual: 'Cierre marcado a mano' };
const num = (v) => {
    if (v === null || v === undefined || v === '')
        return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};
const round = (n, d = 4) => Math.round(n * 10 ** d) / 10 ** d;
function toAmount(v) {
    if (typeof v === 'number')
        return Number.isFinite(v) && v >= 0 && v < 1e9 ? round(v, 2) : null;
    if (typeof v !== 'string')
        return null;
    let s = v.replace(/[^\d.,-]/g, '');
    if (!/\d/.test(s) || s.startsWith('-'))
        return null;
    const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.');
    if (comma >= 0 && dot >= 0)
        s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (comma >= 0)
        s = /,\d{3}$/.test(s) && s.indexOf(',') !== comma ? s.replace(/,/g, '') : s.replace(',', '.');
    else if (dot >= 0 && s.indexOf('.') !== dot)
        s = s.replace(/\./g, '');
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 && n < 1e9 ? round(n, 2) : null;
}
const AMOUNT_KEYS = ['amount', 'price', 'total', 'importe', 'value', 'precio', 'conversion_value'];
function parseAmount(body) {
    const places = [body, body?.data, body?.data?.contact, body?.contact, body?.lead, body?.order, body?.data?.order].filter(p => p && typeof p === 'object');
    for (const p of places)
        for (const k of AMOUNT_KEYS) {
            const n = toAmount(p[k]);
            if (n !== null)
                return n;
        }
    return null;
}
function normalizeGoal(raw) {
    const type = ['purchase', 'booking', 'reply', 'manual'].includes(raw?.type) ? raw.type : 'purchase';
    const label = String(raw?.label ?? '').trim().slice(0, 60) || exports.GOAL_LABELS[type];
    return { type, label, value: toAmount(raw?.value) };
}
const normalizeCurrency = (raw) => { const c = String(raw ?? '').trim().toUpperCase(); return /^[A-Z]{3}$/.test(c) ? c : 'EUR'; };
exports.normalizeCurrency = normalizeCurrency;
const charges = (row) => (Array.isArray(row?.charges) ? row.charges : []).filter((c) => c && !c.failed);
function costOf(rows, camp) {
    const all = rows.flatMap(charges);
    const campCur = (0, exports.normalizeCurrency)(camp?.currency);
    const cpm = num(camp?.cost_per_message);
    if (!all.length)
        return { paid_messages: 0, cost: 0, currency: campCur, basis: 'none', estimated: false, real_messages: 0 };
    const reals = all.filter(c => typeof c.real === 'number' && Number.isFinite(c.real));
    const pending = all.length - reals.length;
    if (!reals.length) {
        return cpm === null
            ? { paid_messages: all.length, cost: null, currency: campCur, basis: 'unknown', estimated: true, real_messages: 0 }
            : { paid_messages: all.length, cost: round(all.length * cpm), currency: campCur, basis: 'estimated', estimated: true, real_messages: 0 };
    }
    const realCur = (0, exports.normalizeCurrency)(reals.find(c => c.cur)?.cur ?? campCur);
    const sum = reals.reduce((a, c) => a + c.real, 0);
    const each = realCur === campCur && cpm !== null ? cpm : sum / reals.length;
    return { paid_messages: all.length, cost: round(sum + pending * each), currency: realCur, basis: pending ? 'mixed' : 'real', estimated: pending > 0, real_messages: reals.length };
}
function spentForBudget(rows, camp) {
    const c = costOf(rows, camp);
    if (c.cost !== null && c.currency === (0, exports.normalizeCurrency)(camp?.currency))
        return c.cost;
    const cpm = num(camp?.cost_per_message);
    return cpm === null ? null : round(c.paid_messages * cpm);
}
function computeResults(camp, rows, ready = true) {
    const goal = normalizeGoal(camp?.goal);
    const currency = (0, exports.normalizeCurrency)(camp?.currency);
    const people = rows.length;
    const base = {
        ready, goal, currency, people, converted: 0, rate: null, revenue: 0, paid_messages: 0, cost: null, cost_currency: currency, cost_estimated: false, cost_basis: 'unknown',
        cost_per_lead: null, cost_per_conversion: null, profit: null, roi: null, currency_mismatch: false, avg_hours_to_convert: null, by_source: {},
        cost_per_message: num(camp?.cost_per_message), budget_limit: num(camp?.budget_limit), budget_spent: null, paused_reason: camp?.paused_reason ? String(camp.paused_reason) : null,
    };
    if (!ready)
        return base;
    const won = rows.filter(r => r.converted_at);
    const revenue = round(won.reduce((a, r) => a + (num(r.conversion_value) ?? 0), 0), 2);
    const cost = costOf(rows, camp);
    const same = cost.currency === currency;
    const times = won.map(r => Date.parse(r.converted_at) - Date.parse(r.created_at)).filter(ms => Number.isFinite(ms) && ms >= 0);
    const by_source = {};
    for (const r of won)
        by_source[r.conversion_source || 'manual'] = (by_source[r.conversion_source || 'manual'] ?? 0) + 1;
    const hasCost = cost.cost !== null;
    const profit = hasCost && same && revenue > 0 ? round(revenue - cost.cost, 2) : null;
    return {
        ...base,
        converted: won.length,
        rate: people ? won.length / people : null,
        revenue,
        paid_messages: cost.paid_messages,
        cost: cost.cost, cost_currency: cost.currency, cost_estimated: cost.estimated, cost_basis: cost.basis,
        cost_per_lead: hasCost && people ? round(cost.cost / people) : null,
        cost_per_conversion: hasCost && won.length ? round(cost.cost / won.length) : null,
        profit,
        roi: profit !== null && cost.cost > 0 ? round(revenue / cost.cost, 2) : null,
        currency_mismatch: !same && revenue > 0,
        avg_hours_to_convert: times.length ? round(times.reduce((a, b) => a + b, 0) / times.length / 3600000, 1) : null,
        by_source,
        budget_spent: spentForBudget(rows, camp),
    };
}
function waitLabel(step, i) {
    const w = step?.when ?? {};
    if (w.mode === 'date')
        return `el ${w.date || '(sin fecha)'} a las ${w.time}`;
    if (w.mode === 'day')
        return w.day ? `${w.day} día(s) después de entrar, a las ${w.time}` : `el día que entra, a las ${w.time}`;
    const m = Number(w.minutes) || 0;
    if (!m)
        return i === 0 ? 'nada más entrar' : 'justo después del anterior';
    const t = m % 1440 === 0 ? `${m / 1440} día(s)` : m % 60 === 0 ? `${m / 60} h` : `${m} min`;
    return `${t} después ${i === 0 ? 'de entrar' : 'del anterior'}`;
}
function lastStepAt(row, iso) {
    const t = Date.parse(String(iso ?? ''));
    const log = Array.isArray(row.log) ? row.log : [];
    const before = log.filter(l => Number.isFinite(Date.parse(l.at)) && Date.parse(l.at) <= t).map(l => Number(l.step) || 0);
    if (before.length)
        return Math.max(...before);
    return row.status === 'waiting' ? (row.step ?? 0) + 1 : (row.step ?? 0);
}
function stepStats(camp, rows) {
    const steps = camp?.steps ?? [];
    const after = (field) => { const out = new Array(steps.length + 1).fill(0); for (const r of rows)
        if (r[field])
            out[Math.min(lastStepAt(r, r[field]), steps.length)]++; return out; };
    const clicked = after('clicked_at'), replied = after('replied_at'), converted = after('converted_at');
    return steps.map((s, i) => {
        const reached = rows.filter(r => r.step > i || (r.step === i && r.status === 'waiting')).length;
        return {
            n: i + 1, id: String(s.id ?? ''), wait: waitLabel(s, i), text: String(s.text ?? ''), media: s.media_type || 'texto', buttons: (s.buttons ?? []),
            reached, reached_pct: rows.length ? Math.round((reached / rows.length) * 1000) / 10 : null,
            clicked_after: clicked[i + 1], replied_after: replied[i + 1], converted_after: converted[i + 1],
            left_after: rows.filter(r => r.status === 'stopped' && r.step === i + 1).length,
            paid_sends: rows.flatMap(charges).filter(c => c.step === i + 1).length,
        };
    });
}
function analysisInput(camp, rows) {
    const r = computeResults(camp, rows, true);
    const entry = camp?.entry ?? {};
    return {
        campaign: {
            goal: { type: r.goal.type, label: r.goal.label, default_value: r.goal.value },
            status: camp?.status ?? 'draft',
            entry: [entry.webhook !== false ? 'formulario externo' : '', entry.direct ? 'primer mensaje' : '', entry.keyword ? 'palabra clave' : '', entry.link_slug ? 'enlace de WhatsApp' : ''].filter(Boolean),
            stops_on_reply: !!camp?.stop_on_reply,
            agent_replies: camp?.agent_replies !== false,
        },
        totals: {
            people: r.people, converted: r.converted, conversion_pct: r.rate === null ? null : Math.round(r.rate * 1000) / 10,
            clicked: rows.filter(x => x.clicked_at).length, replied: rows.filter(x => x.replied_at).length,
            finished: rows.filter(x => x.status === 'done').length, stopped: rows.filter(x => x.status === 'stopped').length, failed: rows.filter(x => x.status === 'failed').length,
            conversions_by_source: r.by_source, revenue: r.revenue, currency: r.currency,
            paid_messages: r.paid_messages, cost: r.cost, cost_currency: r.cost_currency, cost_is_estimated: r.cost_estimated,
            cost_per_person: r.cost_per_lead, cost_per_conversion: r.cost_per_conversion, profit: r.profit, avg_hours_to_convert: r.avg_hours_to_convert,
        },
        messages: stepStats(camp, rows),
    };
}
exports.ANALYSIS_SCHEMA = {
    type: 'object', additionalProperties: false, required: ['summary', 'recommendations'],
    properties: {
        summary: { type: 'string', description: 'Dos o tres frases: cómo va la campaña y dónde se pierde más gente.' },
        recommendations: {
            type: 'array', description: 'De 1 a 6 recomendaciones, de mayor a menor impacto.',
            items: {
                type: 'object', additionalProperties: false, required: ['message', 'problem', 'evidence', 'change', 'alt_text'],
                properties: {
                    message: { type: 'integer', description: 'Número del mensaje al que afecta (campo n). 0 si afecta a toda la campaña.' },
                    problem: { type: 'string', description: 'Problema detectado, en una frase.' },
                    evidence: { type: 'string', description: 'El dato concreto de los facilitados que lo apoya.' },
                    change: { type: 'string', description: 'Cambio que se propone.' },
                    alt_text: { type: 'string', description: 'Texto alternativo completo para ese mensaje, listo para usar, conservando las variables {{…}} y los enlaces del original. Cadena vacía si el cambio no es de texto.' },
                },
            },
        },
    },
};
function cleanAnalysis(raw, steps, people, now = new Date()) {
    const text = (v, max) => String(v ?? '').trim().slice(0, max);
    const recommendations = (Array.isArray(raw?.recommendations) ? raw.recommendations : []).slice(0, 8).map((x) => {
        const n = Math.round(Number(x?.message ?? x?.step) || 0);
        const step = n >= 1 && n <= steps.length ? n : null;
        return { step, step_id: step ? String(steps[step - 1]?.id ?? '') : '', problem: text(x?.problem, 400), evidence: text(x?.evidence, 400), change: text(x?.change, 600), alt_text: step ? text(x?.alt_text, 1000) : '' };
    }).filter((x) => x.problem || x.change);
    return { summary: text(raw?.summary, 1200), recommendations, people, model: exports.ANALYSIS_MODEL, at: now.toISOString() };
}
//# sourceMappingURL=campaign-results.js.map