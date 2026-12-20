import { ProspectingService } from '../prospecting/prospecting.service';
import { SequenceService } from '../prospecting/sequence.service';
import { describeStep, SEQ_VARS } from '../prospecting/sequence.util';

/** Herramientas de prospección para Claude: búsquedas, negocios y secuencia de mensajes. */

const STEP_SCHEMA = {
  type: 'object',
  properties: {
    canal: { type: 'string', enum: ['correo', 'whatsapp'], description: 'correo (por defecto) o whatsapp. El WhatsApp solo sale a los negocios que ya dieron permiso.' },
    dias_espera: { type: 'number', description: 'Días que se esperan desde el mensaje anterior (mínimo 1). En el primer mensaje no cuenta.' },
    condicion: { type: 'string', enum: ['siempre', 'si_pulso_enlace', 'si_no_pulso_enlace'], description: 'Cuándo se envía este mensaje. Las dos últimas necesitan que un correo anterior lleve {{enlace}}.' },
    asunto: { type: 'string', description: 'Asunto del correo. Admite {{negocio}}, {{ciudad}}, {{tipo}}.' },
    texto: { type: 'string', description: 'Texto del correo, en párrafos. Admite {{negocio}}, {{ciudad}}, {{tipo}}, {{frase}} (frase a medida de ese negocio) y {{enlace}}. La firma con foto y el pie de baja se añaden solos: no los escribas.' },
    plantilla: { type: 'string', description: 'Solo WhatsApp: nombre de una plantilla aprobada (ver_secuencia_prospeccion las lista).' },
    variables: { type: 'array', items: { type: 'string' }, description: 'Solo WhatsApp: valor de cada variable de la plantilla, en orden. Admiten {{negocio}}, {{ciudad}}, {{tipo}}.' },
  },
};

export const PROSPECT_TOOLS = [
  {
    name: 'guia_prospeccion',
    description: 'LLAMA A ESTA PRIMERO cuando el usuario quiera buscar negocios, escribirles o montar una secuencia de correos de prospección. Explica el orden de trabajo, lo que se puede y lo que no, y qué hay que confirmar con él.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'listar_busquedas_prospeccion',
    description: 'Lista las búsquedas de negocios (prospección) con su estado, lo encontrado, el gasto y cuántos negocios hay en cada fase.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'crear_busqueda_prospeccion',
    description: 'Crea una búsqueda de negocios en borrador (no gasta nada). Después se lanza con lanzar_busqueda_prospeccion.',
    inputSchema: {
      type: 'object',
      properties: {
        tipos_de_negocio: { type: 'array', items: { type: 'string' }, description: 'Hasta 6, como se buscarían en Google Maps: «clínica dental», «fisioterapia»…' },
        zona: { type: 'string', description: 'Ciudad, o barrio y ciudad' },
        producto: { type: 'string', description: 'Qué se les quiere ofrecer, en una o dos frases. De aquí salen los motivos y el «qué decir» de cada negocio.' },
        nombre: { type: 'string' },
        maximo_negocios: { type: 'number', description: 'Entre 5 y 100 (por defecto 30)' },
        gasto_maximo_usd: { type: 'number', description: 'Tope de gasto en Apify, entre 0,5 y 20 (por defecto 3)' },
        requisitos: {
          type: 'object', description: 'Lo que es obligatorio. Cada requisito deja fuera negocios: pon solo los necesarios.',
          properties: {
            cita_previa: { type: 'boolean' }, web: { type: 'boolean' }, telefono: { type: 'boolean' }, email: { type: 'boolean', description: 'Necesario si se les va a escribir por correo' },
            whatsapp: { type: 'string', enum: ['', 'probable', 'confirmado'] }, min_resenas: { type: 'number' }, excluir_cadenas: { type: 'boolean' },
          },
        },
      },
      required: ['tipos_de_negocio', 'zona'],
    },
  },
  {
    name: 'lanzar_busqueda_prospeccion',
    description: 'Lanza una búsqueda: consulta Google Maps a través de Apify y GASTA dinero de la cuenta de Apify (como mucho el tope de la búsqueda). Confirma antes con el usuario. Tarda unos minutos; el resultado se ve con listar_busquedas_prospeccion.',
    inputSchema: { type: 'object', properties: { busqueda_id: { type: 'string' } }, required: ['busqueda_id'] },
  },
  {
    name: 'listar_negocios_prospeccion',
    description: 'Negocios encontrados, con puntuación, contacto, por qué encajan, fase y cómo van en la secuencia de mensajes.',
    inputSchema: { type: 'object', properties: { busqueda_id: { type: 'string' }, fase: { type: 'string', enum: ['nuevo', 'volver', 'interesado', 'cita', 'no_interesado', 'descartado'] }, buscar: { type: 'string', description: 'Parte del nombre' } } },
  },
  {
    name: 'actualizar_negocio_prospeccion',
    description: 'Apunta el resultado de una visita o llamada a un negocio: cambia su fase, añade una nota o apunta que ha dado permiso para escribirle por WhatsApp. «no_interesado» lo mete en la lista de no molestar.',
    inputSchema: {
      type: 'object',
      properties: {
        negocio_id: { type: 'string' }, fase: { type: 'string', enum: ['nuevo', 'volver', 'interesado', 'no_interesado', 'descartado'] },
        nota: { type: 'string' }, volver_el: { type: 'string', description: 'YYYY-MM-DD, con fase «volver»' },
        permiso_whatsapp: { type: 'boolean', description: 'true solo si el negocio ha dicho expresamente que se le puede escribir por WhatsApp' },
      },
      required: ['negocio_id'],
    },
  },
  {
    name: 'listar_secuencias_prospeccion',
    description: 'Lista las campañas de correo de prospección (secuencias de mensajes): nombre, cuántos mensajes tienen, si están en pausa y cómo van. Una campaña no va unida a una búsqueda: en ella puede entrar cualquier negocio.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'ver_secuencia_prospeccion',
    description: 'Una campaña de correo: sus mensajes, si está en pausa, resultados (enviados, clics, respuestas, bajas), cómo va cada negocio y las plantillas de WhatsApp aprobadas que se pueden usar.',
    inputSchema: { type: 'object', properties: { secuencia_id: { type: 'string' } }, required: ['secuencia_id'] },
  },
  {
    name: 'guardar_secuencia_prospeccion',
    description: 'Crea una campaña de correo (sin secuencia_id, con «nombre») o cambia los mensajes de una que ya existe (con secuencia_id; sustituye a los que hubiera). Guardar no envía nada: los negocios entran con iniciar_secuencia_prospeccion. Enseña antes los textos al usuario.',
    inputSchema: {
      type: 'object',
      properties: {
        secuencia_id: { type: 'string', description: 'Id de la campaña que se cambia. Si se omite, se crea una nueva.' },
        nombre: { type: 'string', description: 'Nombre de la campaña (obligatorio al crearla), p. ej. «Clínicas dentales: agenda»' },
        mensajes: { type: 'array', items: STEP_SCHEMA, description: 'Hasta 6, en orden' },
        enlace: { type: 'string', description: 'Página https a la que lleva {{enlace}}' },
        texto_enlace: { type: 'string', description: 'Texto que se ve en el enlace (p. ej. «Ver cómo funciona»)' },
        maximo_diario: { type: 'number', description: 'Envíos al día de esta campaña, entre 1 y 50 (por defecto 20)' },
        producto: { type: 'string', description: 'El ÚNICO producto o servicio que se ofrece en esta campaña (p. ej. «Agenda en línea»). Cuando un negocio de la campaña escribe por WhatsApp, el agente solo le habla de esto. Indícalo siempre al crear una campaña.' },
        producto_descripcion: { type: 'string', description: 'Qué es ese producto y qué resuelve, en pocas líneas y sin inventar precios: es lo que sabrá el agente al atender a quien venga de la campaña.' },
      },
      required: ['mensajes'],
    },
  },
  {
    name: 'iniciar_secuencia_prospeccion',
    description: 'Mete negocios en una campaña de correo: a partir de ahí reciben los mensajes. ES UN ENVÍO REAL A TERCEROS. Llámala primero SIN «confirmar»: devuelve a quién iría, a quién no y los textos tal como saldrán. Enséñaselo al usuario y solo cuando diga que sí, llámala otra vez con confirmar=true.',
    inputSchema: {
      type: 'object',
      properties: {
        secuencia_id: { type: 'string' },
        negocios: { type: 'array', items: { type: 'string' }, description: 'Ids de los negocios (de cualquier búsqueda). Si se omite, hay que indicar «fase».' },
        fase: { type: 'string', enum: ['nuevo', 'volver', 'interesado'], description: 'Todos los negocios que estén en esa fase' },
        busqueda_id: { type: 'string', description: 'Con «fase»: solo los negocios de esa búsqueda' },
        confirmar: { type: 'boolean', description: 'true solo después de que el usuario haya visto la vista previa y haya dicho que sí' },
      },
      required: ['secuencia_id'],
    },
  },
  {
    name: 'parar_secuencia_prospeccion',
    description: 'Para los envíos: de un negocio concreto (negocio_id) o de toda una campaña de correo (secuencia_id; con reanudar=true vuelve a ponerla en marcha).',
    inputSchema: { type: 'object', properties: { negocio_id: { type: 'string' }, secuencia_id: { type: 'string' }, reanudar: { type: 'boolean' } } },
  },
];

const GUIDE = `PROSPECCIÓN EN FACTUIGN — cómo trabajar con el usuario

Orden:
1. Búsqueda: crear_busqueda_prospeccion (borrador, no gasta) → enseñar el resumen y el tope de gasto → lanzar_busqueda_prospeccion solo con su visto bueno (gasta dinero de Apify).
2. Revisar: listar_negocios_prospeccion. Cada negocio trae por qué encaja y qué decirle.
3. Campaña de correo: mirar las que ya hay (listar_secuencias_prospeccion); si hace falta otra, proponer los mensajes, enseñárselos y guardar_secuencia_prospeccion con un nombre. Guardar no envía nada. Una campaña sirve para negocios de cualquier búsqueda y se puede volver a usar.
4. Envío: iniciar_secuencia_prospeccion (secuencia_id + negocios) SIN confirmar → enseñar a quién va y los textos → con su «sí», otra vez con confirmar=true.
5. Seguimiento: ver_secuencia_prospeccion (enviados, clics, respuestas, bajas).

Cómo decide la secuencia:
- Cada mensaje sale N días después del anterior. Puede ser «siempre», «si pulsó el enlace» o «si no pulsó el enlace».
- Si el negocio RESPONDE (correo o WhatsApp) o se da de baja, la secuencia se para sola y se avisa al usuario.
- La apertura del correo se guarda solo como dato orientativo (muchos programas de correo abren los mensajes sin que nadie los lea); no se decide nada con ella.
- Los correos salen de lunes a viernes de 9 a 19 h, espaciados, con un tope diario.

Reglas que no se saltan:
- WhatsApp: solo plantillas aprobadas y solo a negocios que han dado permiso expreso (permiso_whatsapp en actualizar_negocio_prospeccion). Nunca lo marques por tu cuenta.
- Nunca confirmes un envío ni lances una búsqueda sin que el usuario lo haya aprobado en esta conversación.
- El correo comercial a quien no lo ha pedido exige en España consentimiento previo. Lo seguro es escribir a quien ya ha hablado con el usuario (fase «interesado»). Si quiere escribir a negocios sin contacto previo, recuérdaselo una vez y respeta su decisión.
- Los textos no prometen nada que no sea verdad («estamos por la zona», casos de otros clientes) salvo que el usuario lo confirme.

Textos del correo: cortos (4–6 líneas), de «tú», una sola idea y una sola petición. Variables: ${SEQ_VARS.map(v => `{{${v}}}`).join(', ')}. La firma con foto y el pie de baja se añaden solos.`;

const when = (iso?: string | null) => iso ? new Date(iso).toLocaleString('es-ES', { timeZone: process.env.BUSINESS_TZ || 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const STATE: Record<string, string> = { activo: 'en marcha', terminado: 'terminada', parado: 'parada' };

/** Ejecuta una herramienta de prospección. Devuelve undefined si el nombre no es de aquí. */
export async function callProspectTool(name: string, args: Record<string, any>, tenantId: string, prospecting: ProspectingService, sequence: SequenceService): Promise<string | undefined> {
  if (!PROSPECT_TOOLS.some(t => t.name === name)) return undefined;
  if (!prospecting.enabled()) return 'La prospección no está activada en esta instalación.';
  const AUTHOR = 'Claude (MCP)';

  switch (name) {
    case 'guia_prospeccion': return GUIDE;

    case 'listar_busquedas_prospeccion': {
      const list = await prospecting.listCampaigns(tenantId);
      if (!list.length) return 'No hay búsquedas todavía.';
      return list.map((c: any) => {
        const st = c.stats ?? {}, by = c.leads_by_stage ?? {};
        const phases = Object.entries(by).map(([k, v]) => `${k} ${v}`).join(', ') || 'ninguno';
        return `• ${c.name} — ${c.status}${c.step ? ` (${c.step})` : ''}${c.error ? `\n  ERROR: ${c.error}` : ''}\n  ${(c.sectors ?? []).join(', ')} · ${c.zone} · máx. ${c.max_leads} negocios · tope ${c.max_cost_usd} USD`
          + (c.status === 'lista' ? `\n  Encontrados ${st.found ?? 0} · guardados ${st.saved ?? 0} · gastado ${Number(c.cost_usd ?? 0).toFixed(2)} USD${(st.discards ?? []).length ? `\n  Fuera: ${(st.discards as any[]).map(d => `${d.n} ${d.reason}`).join('; ')}` : ''}` : '')
          + `\n  Negocios por fase: ${phases}\n  id: ${c.id}`;
      }).join('\n\n');
    }

    case 'crear_busqueda_prospeccion': {
      const c = await prospecting.createCampaign(tenantId, {
        name: args.nombre, sectors: args.tipos_de_negocio, zone: args.zona, product: args.producto,
        max_leads: args.maximo_negocios, max_cost_usd: args.gasto_maximo_usd, requirements: args.requisitos ?? {},
      });
      return `Búsqueda creada en borrador: «${c.name}» (${c.sectors.join(', ')} · ${c.zone} · máx. ${c.max_leads} negocios · tope de gasto ${c.max_cost_usd} USD).\nNo se ha gastado nada. Para lanzarla, con el visto bueno del usuario: lanzar_busqueda_prospeccion.\nid: ${c.id}`;
    }

    case 'lanzar_busqueda_prospeccion': {
      await prospecting.startRun(tenantId, String(args.busqueda_id));
      return 'Búsqueda en marcha. Tarda unos minutos. Mira el estado con listar_busquedas_prospeccion.';
    }

    case 'listar_negocios_prospeccion': {
      const leads = await prospecting.listLeads(tenantId, { campaign_id: args.busqueda_id, stage: args.fase, search: args.buscar });
      if (!leads.length) return 'No hay negocios con esos criterios.';
      return leads.slice(0, 60).map((l: any) => {
        const s = l.seq ?? {};
        const seq = l.seq_state ? `\n  Secuencia: ${STATE[l.seq_state] ?? l.seq_state} · ${(s.sent ?? []).length} enviados${s.clicked_at ? ' · pulsó el enlace' : ''}${s.replied_at ? ` · RESPONDIÓ por ${s.replied_via === 'whatsapp' ? 'WhatsApp' : 'correo'}` : ''}${s.stopped_reason ? ` · motivo: ${s.stopped_reason}` : ''}` : '';
        return `• ${l.name} (${l.score}) — ${l.stage}\n  ${l.category} · ${l.address || l.city}\n  Tel: ${l.phone_e164 || 'no'} · Correo: ${(l.emails ?? []).join(', ') || 'no'} · Web: ${l.domain || 'no'} · WhatsApp: ${l.whatsapp_status}${l.wa_consent_at ? ' (dio permiso)' : ''}`
          + `\n  Por qué: ${(l.reasons ?? []).join(' / ')}${l.script ? `\n  Qué decir: ${l.script}` : ''}${seq}\n  id: ${l.id}`;
      }).join('\n\n') + (leads.length > 60 ? `\n\n(${leads.length - 60} más: filtra por fase o por nombre)` : '');
    }

    case 'actualizar_negocio_prospeccion': {
      const id = String(args.negocio_id);
      const done: string[] = [];
      if (args.fase || args.nota) {
        const l = await prospecting.updateLead(tenantId, id, { stage: args.fase, note: args.nota, next_date: args.volver_el }, AUTHOR);
        done.push(`fase: ${l.stage}${args.nota ? ' (nota guardada)' : ''}`);
      }
      if (typeof args.permiso_whatsapp === 'boolean') {
        await sequence.setWaConsent(tenantId, id, args.permiso_whatsapp, AUTHOR);
        done.push(args.permiso_whatsapp ? 'permiso de WhatsApp apuntado' : 'permiso de WhatsApp retirado');
      }
      return done.length ? `Hecho — ${done.join(' · ')}.` : 'No has indicado nada que cambiar.';
    }

    case 'listar_secuencias_prospeccion': {
      const list = await sequence.list(tenantId);
      if (!list.length) return 'No hay campañas de correo todavía. Se crean con guardar_secuencia_prospeccion (con «nombre» y «mensajes»).';
      return list.map(q => `• ${q.name}${q.paused ? ' — EN PAUSA' : ''}\n  ${q.steps} mensajes${q.steps ? '' : ' (sin escribir)'} · ${q.total} negocios (${q.active} en marcha) · pulsaron el enlace ${q.clicked} · respondieron ${q.replied}\n  id: ${q.id}`).join('\n\n');
    }

    case 'ver_secuencia_prospeccion': {
      const r = await sequence.get(tenantId, String(args.secuencia_id));
      const s = r.summary, q = r.sequence;
      return [
        `Campaña de correo «${r.name}»${q.paused ? ' — EN PAUSA' : ''}`,
        q.steps.length ? q.steps.map(describeStep).join('\n') : 'Sin mensajes todavía.',
        `Producto que se ofrece: ${q.product || 'SIN INDICAR (el agente no sabrá a qué ceñirse)'}${q.product_info ? ` — ${q.product_info}` : ''}`,
        `Enlace: ${q.link || 'ninguno'}${q.link ? ` («${q.link_text}»)` : ''} · tope diario: ${q.daily_limit}`,
        `Resultados: ${s.total} negocios (${s.active} en marcha, ${s.finished} terminados, ${s.stopped} parados) · correos ${s.emails} · WhatsApp ${s.whatsapps} · pulsaron el enlace ${s.clicked} · respondieron ${s.replied} · bajas ${s.unsubscribed} · fallos ${s.errors} · aperturas (orientativo) ${s.opened_approx}`,
        r.people.length ? 'Negocio a negocio:\n' + r.people.map(p => `- ${p.name}: ${STATE[p.state] ?? p.state} · ${p.sent} enviados${p.clicked_at ? ' · pulsó' : ''}${p.replied_at ? ` · respondió (${p.replied_via})` : ''}${p.next_at ? ` · siguiente ${when(p.next_at)}` : ''}${p.stopped_reason ? ` · ${p.stopped_reason}` : ''}${p.error ? ` · fallo: ${p.error}` : ''}`).join('\n') : '',
        r.templates.length ? 'Plantillas de WhatsApp aprobadas:\n' + r.templates.map(t => `- ${t.name} (${t.params} variables): ${t.text.replace(/\s+/g, ' ').slice(0, 160)}`).join('\n') : (r.templates_error || 'No hay plantillas de WhatsApp aprobadas.'),
        r.smtp ? '' : 'AVISO: el correo saliente no está configurado.',
      ].filter(Boolean).join('\n\n');
    }

    case 'guardar_secuencia_prospeccion': {
      const steps = (Array.isArray(args.mensajes) ? args.mensajes : []).map((m: any) => ({
        channel: m?.canal === 'whatsapp' ? 'whatsapp' : 'email', wait_days: m?.dias_espera,
        when: m?.condicion === 'si_pulso_enlace' ? 'clic' : m?.condicion === 'si_no_pulso_enlace' ? 'sin_clic' : 'siempre',
        subject: m?.asunto, body: m?.texto, template: m?.plantilla, params: m?.variables,
      }));
      const dto = { steps, link: args.enlace, link_text: args.texto_enlace, daily_limit: args.maximo_diario, ...(args.producto !== undefined ? { product: args.producto } : {}), ...(args.producto_descripcion !== undefined ? { product_info: args.producto_descripcion } : {}), ...(args.nombre ? { name: args.nombre } : {}) };
      const r = args.secuencia_id ? await sequence.save(tenantId, String(args.secuencia_id), dto) : await sequence.create(tenantId, dto);
      return `Campaña de correo «${r.name}» ${args.secuencia_id ? 'guardada' : 'creada'} (${r.sequence.steps.length} mensajes). No se ha enviado nada.\n\n${r.sequence.steps.map(describeStep).join('\n')}\n\nid: ${r.id}\nPara meter negocios: iniciar_secuencia_prospeccion con ese id (primero sin confirmar).`;
    }

    case 'iniciar_secuencia_prospeccion': {
      const r = await sequence.enroll(tenantId, String(args.secuencia_id), { ids: args.negocios, stage: args.fase, campaign_id: args.busqueda_id, confirm: args.confirmar === true }, AUTHOR);
      const excluded = r.excluded.length ? `\nSe quedan fuera (${r.excluded.length}):\n${r.excluded.map(e => `- ${e.name}: ${e.reason}`).join('\n')}` : '';
      if (r.done) return `Hecho: ${r.will} negocios han entrado en la campaña «${r.sequence_name}». ${r.note}${r.paused ? '\nAVISO: la campaña está en pausa; no saldrá nada hasta reanudarla.' : ''}${excluded}`;
      if (!r.will) return `Ningún negocio puede entrar en la campaña «${r.sequence_name}».${excluded}`;
      return [
        `VISTA PREVIA — todavía no se ha enviado nada. En la campaña «${r.sequence_name}» entrarían ${r.will} negocios (como mucho ${r.daily_limit} envíos al día):`,
        r.people.map(p => `- ${p.name}${p.to ? ` → ${p.to}` : ''}`).join('\n') + excluded,
        `Así le saldrían a ${r.preview_for}:`,
        r.preview.map(p => `${p.n}. ${p.channel === 'email' ? 'Correo' : 'WhatsApp'} · ${p.when}${p.cond ? ` · ${p.cond}` : ''}${p.subject ? `\nAsunto: ${p.subject}` : ''}\n${p.text}`).join('\n\n'),
        `${r.note}\nEnséñaselo al usuario. Solo si dice que sí, repite la llamada con confirmar=true.`,
      ].join('\n\n');
    }

    case 'parar_secuencia_prospeccion': {
      if (args.negocio_id) { const r = await sequence.stop(tenantId, String(args.negocio_id)); return r.changed ? 'Ese negocio ya no recibirá más mensajes.' : 'Ese negocio no tenía la secuencia en marcha.'; }
      if (args.secuencia_id) { const r = await sequence.pause(tenantId, String(args.secuencia_id), args.reanudar !== true); return r.paused ? 'Campaña en pausa: no sale ningún mensaje hasta reanudarla.' : 'Campaña reanudada.'; }
      return 'Indica negocio_id o secuencia_id.';
    }
  }
  return undefined;
}
