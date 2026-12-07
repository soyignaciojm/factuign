"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isFreeDomain = exports.isDisposable = exports.sha256 = exports.validEmail = exports.validSlug = exports.RESERVED_SLUGS = exports.HOUR = exports.DAY = void 0;
exports.slugify = slugify;
exports.normalizeEmail = normalizeEmail;
exports.emailHash = emailHash;
exports.signToken = signToken;
exports.readToken = readToken;
exports.daysLeft = daysLeft;
exports.lifecycleStep = lifecycleStep;
exports.fmtDate = fmtDate;
exports.madridHour = madridHour;
const crypto_1 = require("crypto");
exports.DAY = 86_400_000;
exports.HOUR = 3_600_000;
exports.RESERVED_SLUGS = new Set(['www', 'api', 'app', 'admin', 'prov', 'mail', 'smtp', 'imap', 'ftp', 'ns', 'ns1', 'ns2', 'status', 'prueba', 'test', 'demo', 'root', 'soporte', 'support', 'static', 'cdn', 'prueba-interna']);
function slugify(text) {
    let s = String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
        .replace(/\b(s\.?l\.?u?\.?|s\.?a\.?|s\.?c\.?p?\.?)\s*$/i, '')
        .replace(/[^a-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 24).replace(/-$/, '');
    if (s.length < 3)
        s = `cliente-${s}`.replace(/-$/, '');
    if (s.length < 3 || exports.RESERVED_SLUGS.has(s))
        s = `${s}-app`.replace(/^-/, 'cliente-');
    return s;
}
const validSlug = (s) => /^[a-z0-9][a-z0-9-]{2,30}$/.test(s) && !s.endsWith('-') && !s.includes('--') && !exports.RESERVED_SLUGS.has(s);
exports.validSlug = validSlug;
const validEmail = (e) => /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(e) && e.length <= 160;
exports.validEmail = validEmail;
function normalizeEmail(email) {
    const e = String(email ?? '').trim().toLowerCase();
    const at = e.lastIndexOf('@');
    if (at < 1)
        return e;
    let local = e.slice(0, at).split('+')[0];
    let domain = e.slice(at + 1);
    if (domain === 'googlemail.com')
        domain = 'gmail.com';
    if (domain === 'gmail.com')
        local = local.replace(/\./g, '');
    return `${local}@${domain}`;
}
function emailHash(email, secret) {
    return (0, crypto_1.createHmac)('sha256', `saas-email:${secret}`).update(normalizeEmail(email)).digest('hex');
}
const sha256 = (v) => (0, crypto_1.createHash)('sha256').update(v).digest('hex');
exports.sha256 = sha256;
const DISPOSABLE = new Set(['mailinator.com', 'guerrillamail.com', 'guerrillamail.net', '10minutemail.com', 'tempmail.com', 'temp-mail.org', 'yopmail.com', 'trashmail.com', 'sharklasers.com', 'getnada.com', 'maildrop.cc', 'throwawaymail.com', 'fakeinbox.com', 'dispostable.com', 'mohmal.com', 'emailondeck.com', 'tempail.com', 'mintemail.com', 'moakt.com', 'tmpmail.org', 'tmpmail.net', 'mailnesia.com', 'spamgourmet.com', 'mytemp.email', 'burnermail.io']);
const isDisposable = (domain) => DISPOSABLE.has(domain);
exports.isDisposable = isDisposable;
const FREE = new Set(['gmail.com', 'hotmail.com', 'hotmail.es', 'outlook.com', 'outlook.es', 'yahoo.com', 'yahoo.es', 'icloud.com', 'live.com', 'msn.com', 'proton.me', 'protonmail.com', 'me.com', 'gmx.com', 'gmx.es', 'telefonica.net', 'movistar.es', 'orange.es', 'ono.com']);
const isFreeDomain = (domain) => FREE.has(domain);
exports.isFreeDomain = isFreeDomain;
function signToken(id, purpose, secret, ttlMs, now = Date.now()) {
    const exp = Math.floor((now + ttlMs) / 1000);
    const mac = (0, crypto_1.createHmac)('sha256', `saas-${purpose}:${secret}`).update(`${id}.${exp}`).digest('base64url');
    return `${id}.${exp}.${mac}`;
}
function readToken(token, purpose, secret, now = Date.now()) {
    const [id, exp, mac] = String(token ?? '').split('.');
    if (!id || !exp || !mac || !/^\d+$/.test(exp))
        return null;
    const good = (0, crypto_1.createHmac)('sha256', `saas-${purpose}:${secret}`).update(`${id}.${exp}`).digest();
    let given;
    try {
        given = Buffer.from(mac, 'base64url');
    }
    catch {
        return null;
    }
    if (given.length !== good.length || !(0, crypto_1.timingSafeEqual)(given, good))
        return null;
    return Number(exp) * 1000 >= now ? id : null;
}
function daysLeft(until, now = Date.now()) {
    if (!until)
        return null;
    return Math.max(0, Math.ceil((Date.parse(until) - now) / exports.DAY));
}
function lifecycleStep(inst, now = Date.now()) {
    if (inst.license_kind !== 'trial' || !inst.trial_ends_at)
        return { do: 'none' };
    const ends = Date.parse(inst.trial_ends_at);
    const notices = inst.notices ?? {};
    if (inst.status === 'trial') {
        if (now >= ends)
            return { do: 'expire' };
        const left = Math.ceil((ends - now) / exports.DAY);
        for (const days of [1, 3, 7]) {
            if (left <= days)
                return notices[String(days)] ? { do: 'none' } : { do: 'notice', days };
        }
        return { do: 'none' };
    }
    if (inst.status === 'expired') {
        const deleteAt = Date.parse(inst.delete_after ?? inst.trial_ends_at);
        const warned = inst.delete_warned_at ? Date.parse(inst.delete_warned_at) : NaN;
        if (now >= deleteAt) {
            if (Number.isNaN(warned))
                return { do: 'warn_delete' };
            return now - warned >= exports.DAY ? { do: 'delete' } : { do: 'none' };
        }
        if (!notices.expired)
            return { do: 'notice_expired' };
    }
    return { do: 'none' };
}
function fmtDate(iso, withTime = true) {
    if (!iso)
        return '';
    const d = typeof iso === 'string' ? new Date(iso) : iso;
    return new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(d);
}
function madridHour(now = new Date()) {
    return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hour12: false }).format(now)) % 24;
}
//# sourceMappingURL=saas.util.js.map