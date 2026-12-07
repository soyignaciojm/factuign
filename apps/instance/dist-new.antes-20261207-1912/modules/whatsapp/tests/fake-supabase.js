"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.fakeSupabase = fakeSupabase;
function fakeSupabase(seed = {}) {
    const db = {};
    for (const [k, v] of Object.entries(seed))
        db[k] = v.map(r => ({ ...r }));
    let seq = 1;
    const authUsers = [];
    const calls = { createUser: [], deleteUser: [], generateLink: [] };
    const orPart = (part) => (r) => {
        const m = /^([a-z_]+)\.(eq|is|in)\.(.*)$/.exec(part.trim());
        if (!m)
            return false;
        const [, col, op, val] = m;
        if (op === 'eq')
            return String(r[col]) === val;
        if (op === 'is')
            return val === 'null' ? r[col] == null : false;
        return val.replace(/^\(|\)$/g, '').split(',').includes(String(r[col]));
    };
    const splitOr = (expr) => expr.split(/,(?![^(]*\))/);
    function from(table) {
        db[table] = db[table] ?? [];
        const st = { filters: [], op: 'select', patch: null, rows: [], lim: 0, one: false, order: null };
        const match = (r) => st.filters.every(f => f(r));
        const exec = () => {
            if (st.op === 'insert') {
                const created = st.rows.map(r => ({ id: r.id ?? `${table}-${seq++}`, created_at: new Date(Date.now() + seq).toISOString(), ...r }));
                db[table].push(...created);
                return { data: st.one ? { ...created[0] } : created.map(r => ({ ...r })), error: null };
            }
            let rows = db[table].filter(match);
            if (st.op === 'update')
                rows.forEach(r => Object.assign(r, st.patch));
            if (st.op === 'delete') {
                db[table] = db[table].filter(r => !match(r));
                return { data: null, error: null };
            }
            if (st.order) {
                const { col, asc } = st.order;
                rows = rows.slice().sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (asc ? 1 : -1));
            }
            if (st.lim)
                rows = rows.slice(0, st.lim);
            const out = rows.map(r => ({ ...r }));
            return { data: st.one ? (out[0] ?? null) : out, error: null, count: out.length };
        };
        const o = {
            select: () => o,
            insert: (r) => { st.op = 'insert'; st.rows = [].concat(r); return o; },
            update: (p) => { st.op = 'update'; st.patch = p; return o; },
            delete: () => { st.op = 'delete'; return o; },
            eq: (k, v) => { st.filters.push(r => r[k] === v); return o; },
            neq: (k, v) => { st.filters.push(r => r[k] !== v); return o; },
            in: (k, v) => { st.filters.push(r => v.includes(r[k])); return o; },
            is: (k, v) => { st.filters.push(r => (v === null ? r[k] == null : r[k] === v)); return o; },
            or: (expr) => { const parts = splitOr(expr).map(orPart); st.filters.push(r => parts.some(f => f(r))); return o; },
            order: (col, opts) => { st.order = { col, asc: opts?.ascending !== false }; return o; },
            limit: (n) => { st.lim = n; return o; },
            single: () => { st.one = true; return Promise.resolve(exec()); },
            maybeSingle: () => { st.one = true; return Promise.resolve(exec()); },
            then: (res, rej) => Promise.resolve(exec()).then(res, rej),
        };
        for (const name of ['gt', 'gte', 'lt', 'lte', 'ilike', 'like', 'not', 'contains', 'range'])
            o[name] = () => o;
        return o;
    }
    const auth = {
        admin: {
            createUser: async (p) => {
                calls.createUser.push(p);
                if (authUsers.some(u => u.email === p.email))
                    return { data: { user: null }, error: { message: 'User already registered' } };
                const user = { id: `auth-${seq++}`, email: p.email };
                authUsers.push(user);
                return { data: { user }, error: null };
            },
            deleteUser: async (id) => { calls.deleteUser.push(id); return { data: {}, error: null }; },
            generateLink: async (p) => { calls.generateLink.push(p); return { data: { properties: { action_link: `https://enlace.test/recuperar?correo=${p.email}` } }, error: null }; },
        },
    };
    return { from, auth, rpc: async () => ({ data: true, error: null }), db, calls };
}
//# sourceMappingURL=fake-supabase.js.map