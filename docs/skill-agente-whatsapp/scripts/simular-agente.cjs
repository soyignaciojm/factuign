#!/usr/bin/env node
/**
 * Simula una conversación con el agente de WhatsApp de factuIGN SIN enviar nada real.
 *
 * Uso (desde apps/instance, con dist-new compilado):
 *   node ~/.claude/skills/agente-whatsapp-factuign/scripts/simular-agente.cjs "Hola, ¿cuánto cuesta el curso?" "Soy Laura Peña"
 *   node …/simular-agente.cjs --cliente <id-de-cliente> "¿Tengo alguna factura pendiente?" "<<CORREO REAL>>"
 *   node …/simular-agente.cjs --seguimiento "¿Me pasas la información del curso?" "<<SEGUIMIENTO>>" "No me interesa"
 *
 * Qué es real y qué no:
 *  - Real: el prompt del agente, sus herramientas, la llamada a OpenAI y las LECTURAS de la base de datos
 *    (texto del negocio, formaciones programadas, ficha del cliente).
 *  - Simulado: WhatsApp (no se envía ningún mensaje), los correos de aviso, las reservas de cita, las facturas
 *    y TODAS las escrituras en la base de datos. La base de conocimiento va vacía (por eso puede faltarle
 *    algún enlace o precio que en real sí tiene).
 * Marcadores: «<<CORREO REAL>>» = el cliente escribe su correo correcto; «<<SEGUIMIENTO>>» = pasa un día y
 * el agente envía el mensaje de seguimiento.
 */
const fs = require('fs');
const { createRequire } = require('module');
const req = createRequire(process.cwd() + '/');
if (!fs.existsSync('.env') || !fs.existsSync('dist-new')) { console.error('Ejecútalo desde apps/instance (hace falta .env y dist-new).'); process.exit(1); }
const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split('\n').filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]));
Object.assign(process.env, env);
const { createClient } = req('@supabase/supabase-js');
const { WhatsappInboxService } = req('./dist-new/modules/whatsapp/whatsapp-inbox.service.js');
const real = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY);
// Sustituto de una consulta: se puede encadenar cualquier cosa y al resolverse devuelve `data`.
const dummy = data => { const o = new Proxy(function () {}, { get: (_, k) => (k === 'then' ? r => r({ data, error: null }) : () => o), apply: () => o }); return o; };

const argv = process.argv.slice(2);
let clientId = null; const msgs = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--cliente') clientId = argv[++i];
  else if (argv[i] === '--seguimiento') continue;
  else msgs.push(argv[i]);
}
if (!msgs.length) { console.error('Indica al menos un mensaje del cliente.'); process.exit(1); }

(async () => {
  const { data: tenant } = await real.from('tenants').select('id').limit(1).single();
  const client = clientId ? (await real.from('clients').select('email').eq('id', clientId).maybeSingle()).data : null;
  const history = [];
  const conv = { id: '00000000-0000-4000-8000-0000000000cc', phone: '+34000000000', client_id: clientId, contact_data: {}, ai_agent_enabled: true };
  const line = (who, t) => console.log(`  ${who} ${String(t).replace(/\n/g, ' ⏎ ')}`);

  for (const m of msgs) {
    if (m === '<<SEGUIMIENTO>>') {
      const t = 'Hola, ayer te pasé la información que me pediste. ¿Pudiste verla? Si tienes cualquier duda, dímelo por aquí y te la resuelvo.';
      history.push({ direction: 'outbound', content: t });
      conv.contact_data._followup = { ...(conv.contact_data._followup || {}), state: 'sent', sent_at: new Date().toISOString() };
      line('(al día siguiente) Agente:', t); continue;
    }
    const text = m === '<<CORREO REAL>>' ? (client?.email ?? 'sin-correo@example.com') : m;
    line('Cliente:', m === '<<CORREO REAL>>' ? '(escribe su correo correcto)' : text);
    if (conv.ai_agent_enabled === false) { line('Agente: ', '(bloqueado: ya no contesta)'); continue; }
    history.push({ direction: 'inbound', content: text });
    const out = [];
    const sb = {
      rpc: async () => ({ data: true, error: null }),
      from: tb => {
        if (tb === 'whatsapp_messages') return dummy([...history].reverse().slice(0, 10));
        const b = real.from(tb);
        return new Proxy(b, { get: (o, k) => (['update', 'insert', 'upsert', 'delete'].includes(k) ? () => dummy(null) : (typeof o[k] === 'function' ? o[k].bind(o) : o[k])) });
      },
    };
    const mail = label => async o => out.push(`[CORREO A IGNACIO · ${label}: ${JSON.stringify(o, (k, v) => (['to', 'primaryColor', 'inboxUrl'].includes(k) ? undefined : v)).slice(0, 320)}]`);
    const svc = Object.create(WhatsappInboxService.prototype);
    Object.assign(svc, {
      sb, config: { get: (k, d) => env[k] ?? d }, logger: { log() {}, warn() {}, error: e => out.push('ERROR ' + e) },
      MAX_AI_REPLIES_PER_CONVERSATION: 50, contactColumn: true,
      ycloud: { sendText: async (_p, t) => { out.push(t); return 'x'; } },
      aiKnowledge: { retrieveKnowledge: async () => [] },
      appointments: { bookFromAgent: async p => { out.push(`[RESERVA DE VIDEOLLAMADA: ${JSON.stringify({ fecha: p.date, hora: p.time, motivo: p.subject, ...p.details })}]`); return { handled: true }; } },
      invoices: { create: async () => { out.push('[EMITE FACTURA]'); return { id: 'f', invoice_number: 'FAC-SIMULADA', payment_link: 'https://pago.example/simulado' }; }, updateStatus: async () => {} },
      notifications: {
        sendHandoffEmail: mail('DUDAS / NOTA AL DEPARTAMENTO'), sendNewLeadEmail: mail('LEAD'), sendSecurityAlertEmail: mail('SEGURIDAD'),
        sendPhoneCallRequestEmail: mail('LLAMAR POR TELÉFONO'), sendNoInterestEmail: mail('NO LE INTERESA'), sendEnrollmentEmail: mail('INSCRIPCIÓN'),
      },
      systemeMcp: {}, links: {}, followups: {}, clients: { create: async () => ({ id: 'cliente-simulado' }) },
    });
    svc.saveMessage = async () => {}; svc.captureLead = async () => true;
    await svc.onInboundFollowup(conv);
    try { await svc.aiReply(tenant.id, conv, text); } catch (e) { out.push('ERROR ' + (e.response?.data?.error?.message ?? e.message)); }
    await new Promise(r => setTimeout(r, 250));
    if (!out.length) line('Agente: ', '(sin respuesta)');
    for (const o of out) { line('Agente: ', client?.email ? o.split(client.email).join('(correo)') : o); if (!o.startsWith('[')) history.push({ direction: 'outbound', content: o }); }
  }
  const d = conv.contact_data;
  console.log('\n  Estado final →', JSON.stringify({
    agente_activo: conv.ai_agent_enabled, bloqueado: !!d._blocked, verificado: !!d._verified_at,
    seguimiento: d._followup ? d._followup.state : null, llamada_pendiente: d._call_request ? { cuando: d._call_request.when, correo: d._call_request.email || null } : null,
    no_le_interesa: d._no_interest ? d._no_interest.reason : null,
  }));
})().catch(e => { console.error('ERROR', e.response?.data?.error?.message ?? e.message); process.exit(1); });
