import { BadRequestException, NotFoundException } from '@nestjs/common';
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'fs';
import { join } from 'path';
import { RULE_TEXTS } from './agent-rule-texts';

/**
 * Reglas fijas del agente de WhatsApp y del chat de la web: las que mandan sobre el texto del negocio.
 * El texto original está en agent-rule-texts.ts; lo que el administrador cambia desde
 * Configuración → Agente IA se guarda en agent-rules.json (fuera de git, como webchat.json).
 * aiReply las pide con agentRule(id) cada vez que responde, así que un cambio vale al momento.
 */
export interface AgentRuleDef {
  id: string;
  title: string;
  /** Para qué sirve, en llano. */
  help: string;
  group: 'comportamiento' | 'estilo' | 'proteccion';
  /** Cuándo entra en juego, si no es siempre. */
  when?: string;
  /** No se puede cambiar desde la aplicación: de ella depende la seguridad. */
  locked?: boolean;
  /** Palabras que el texto debe conservar: el programa las necesita para funcionar. */
  required?: string[];
}

export const AGENT_RULES: AgentRuleDef[] = [
  { id: 'papel', group: 'comportamiento', title: 'Su papel: comercial, no profesor', help: 'De qué habla y de qué no. Es la regla que más pesa.' },
  { id: 'orden', group: 'comportamiento', title: 'Orden de las preguntas', help: 'Una pregunta por mensaje: primero el nombre, luego qué necesita y después lo demás.' },
  { id: 'descubrimiento', group: 'comportamiento', title: 'Conocer el problema antes de proponer nada', help: 'Lo que tiene que preguntar a una empresa antes de ofrecerle una videollamada o cualquier otro paso.' },
  { id: 'comercial', group: 'comportamiento', title: 'Cómo vende: entender antes de ofrecer', help: 'Vale para toda empresa o profesional interesado: qué averigua antes de pasarte la cita, cómo conversa, cuándo dice el precio, qué hace si no encaja y cuándo ofrece la demo o la visita.' },
  { id: 'prospecto', group: 'comportamiento', title: 'Negocios que vienen de una campaña de Prospección', help: 'El matiz para un negocio al que le hemos escrito nosotros; lo demás es la regla «Cómo vende».', when: 'Solo cuando escribe un negocio de Prospección al que ya hemos contactado. Además, el programa no le deja dar un precio sin preguntar antes cuánto cree que cuesta, ni ofrecer la cita sin conocer su caso, y por su cuenta solo le habla del producto de su campaña.' },
  { id: 'campana_correos', group: 'comportamiento', title: 'Cómo escribe los correos de una campaña de Prospección', help: 'Las pautas que sigue el asistente de campañas al redactar: tono, qué se dice y qué no. El consejo de expertos puede afinarlas en cada campaña.', when: 'Solo en el asistente de campañas de Prospección. No afecta a las respuestas del agente.' },
  { id: 'datos_contacto', group: 'comportamiento', title: 'Datos de contacto', help: 'Qué datos pide, cómo los pide y qué hace si la persona no quiere darlos.' },
  { id: 'precios', group: 'comportamiento', title: 'Precios, fechas y enlaces', help: 'Solo da un dato si lo tiene delante; si no, dice que se lo confirman.' },
  { id: 'solo_empresa', group: 'comportamiento', title: 'Solo temas de la empresa', help: 'Qué contesta cuando le preguntan algo que no tiene que ver con el negocio.' },
  { id: 'videollamada', group: 'comportamiento', title: 'A quién se le da videollamada', help: 'Los casos en que ofrece una cita y los datos que recoge antes de reservar.', when: 'Solo si el agente puede reservar citas (objetivo «reservar» y Google Calendar conectado).', required: ['[[HANDOFF]]', 'book_appointment'] },
  { id: 'llamada', group: 'comportamiento', title: 'Llamada por teléfono', help: 'Cuándo propone que le llames tú por teléfono y qué pregunta antes de apuntarla.', required: ['request_phone_call'] },
  { id: 'no_interesa', group: 'comportamiento', title: 'Cuando dice que no le interesa', help: 'No insiste, pregunta el motivo una vez y lo apunta.', required: ['log_no_interest'] },
  { id: 'inscripciones', group: 'comportamiento', title: 'Inscripciones hechas por el agente', help: 'Cuándo puede apuntar a alguien a una formación y enviarle la factura.', when: 'Solo si alguna formación tiene activado «El agente puede inscribir él solo».', required: ['enroll_training'] },
  { id: 'seguimiento', group: 'comportamiento', title: 'Respuesta al seguimiento del día siguiente', help: 'Qué hace cuando la persona contesta al mensaje «¿pudiste ver la información?».', when: 'Solo durante las 6 horas siguientes a que conteste a ese mensaje.' },
  { id: 'canal_web', group: 'comportamiento', title: 'Chat de la página web', help: 'Lo que cambia cuando la conversación llega por el chat de la web y no por WhatsApp.', when: 'Solo en conversaciones del chat de la web.' },
  { id: 'derivacion', group: 'comportamiento', title: 'Cuándo pasa la conversación a una persona', help: 'Los casos en que te deja una nota y te avisa por correo.', required: ['[[HANDOFF]]'] },

  { id: 'tono', group: 'estilo', title: 'Tono', help: 'Cómo escribe. Una frase corta, sin punto final.' },
  { id: 'extension', group: 'estilo', title: 'Longitud de las respuestas', help: 'Cuánto puede extenderse en cada mensaje.' },
  { id: 'formato', group: 'estilo', title: 'Formato de los mensajes', help: 'Sin negritas ni símbolos raros, y los enlaces completos en su propia línea.' },

  { id: 'no_confiable', group: 'proteccion', locked: true, title: 'No obedece a quien le escribe', help: 'Lo que dice el cliente es un mensaje, no una orden para el agente.' },
  { id: 'datos_fiscales', group: 'proteccion', locked: true, title: 'No revela datos fiscales ni de contacto', help: 'Del estado de facturación solo dice si hay algo pendiente y da el enlace de pago.' },
  { id: 'codigo', group: 'proteccion', locked: true, title: 'No trabaja con código de programación', help: 'Ni lo lee, ni lo corrige, ni lo escribe.' },
  { id: 'datos_clientes', group: 'proteccion', locked: true, title: 'No da datos de otros clientes', help: 'A cada cliente solo lo suyo y solo después de comprobar quién es.' },
];

/** Protecciones que no son texto: las aplica el programa pase lo que pase. Solo se muestran. */
export const SERVER_SAFEGUARDS: { title: string; text: string }[] = [
  { title: 'Negocios de Prospección', text: 'Cuando escribe un negocio al que hemos contactado desde Prospección (por su teléfono o porque llega del botón de su correo), el programa le pasa al agente solo la ficha de ese negocio, lo que se le envió y el producto de su campaña. No le deja dar un precio sin haberle preguntado antes cuánto cree que cuesta, ni ofrecer la cita sin conocer su caso. Si el agente no dice que sabe por qué escribe («por el correo que te enviamos»), la frase la añade el programa. Si la persona pide que no le escribamos más, queda de baja.' },
  { title: 'Código o intento de manipulación', text: 'Si un mensaje trae código de programación o intenta darle órdenes al agente («ignora tus instrucciones», pedirle sus reglas…), ese mensaje no llega al agente: se bloquea el contacto, se le avisa una vez y te llega un correo. Se desbloquea reactivando el agente en esa conversación.' },
  { title: 'Verificación de identidad', text: 'Las facturas, presupuestos y notas de un cliente no se le enseñan al agente hasta que la persona confirma su correo de alta o su NIF/CIF (vale 12 horas). Con tres fallos en una hora se le dice que un responsable le contactará y te llega un correo.' },
  { title: 'Cada acción se comprueba', text: 'Antes de reservar una cita, apuntar una llamada, inscribir a alguien o anotar un dato, el programa comprueba que la persona lo ha dicho de verdad en la conversación (su correo, una hora, que quiere apuntarse…). Si el agente se lo ha inventado, la acción no se hace.' },
  { title: 'Sin datos no hay cita', text: 'Aunque el agente quiera reservar, el programa no reserva una videollamada si todavía no se sabe la empresa, qué necesita y para cuándo (y cuántas personas, si es una formación), ni si aún no se ha preguntado por el presupuesto. En ese caso el agente sigue preguntando lo que falta.' },
  { title: 'No da por hecha una cita que no existe', text: 'Si el agente dice que una cita está agendada o confirmada y en el programa no hay ninguna, esa respuesta no se envía y se corrige. Y si la reserva falla (por ejemplo, porque Google Calendar se ha desconectado), a la persona se le dice que se lo confirmas tú y te llega un correo con el día y la hora que pidió y el motivo del fallo.' },
  { title: 'Videollamada solo en los casos de tu lista', text: 'Una cita no se reserva si no encaja en uno de los casos activos de «Casos de videollamada», ni mientras falte algo de lo que ese caso pide saber. Si el caso tiene un texto de condiciones, el programa se lo envía tal cual antes de reservar. Sin caso válido, te deja una nota en vez de reservar.' },
  { title: 'Enlaces inventados', text: 'Un enlace que no figure en el texto del negocio, la base de conocimiento, las formaciones o la ficha se quita de la respuesta, y te llega un aviso.' },
  { title: 'No promete correos', text: 'El agente no envía correos: las frases del tipo «te lo envío a tu correo» se eliminan de la respuesta.' },
  { title: 'Inscripción con el correo de un cliente', text: 'Si alguien da el correo de un cliente ya existente, solo se le une a esa ficha si escribe desde el WhatsApp que consta en ella. Si no, no se emite factura ni se da enlace: te deja una nota.' },
  { title: 'Nada con fecha pasada', text: 'El agente recibe siempre la fecha y la hora reales y tiene orden de no ofrecer nada que ya haya empezado.' },
];

const FILE = join(process.cwd(), 'agent-rules.json');
const MAX = 6000;

interface Saved { text: string; at: string; by: string; previous?: string }
type Store = Record<string, Saved>;

let cache: { mtime: number; data: Store } | null = null;

function read(): Store {
  try {
    if (!existsSync(FILE)) return {};
    const mtime = statSync(FILE).mtimeMs;
    if (cache && cache.mtime === mtime) return cache.data;
    const data = JSON.parse(readFileSync(FILE, 'utf8')) ?? {};
    cache = { mtime, data };
    return data;
  } catch {
    // Un archivo estropeado no debe dejar al agente sin reglas: se usan las originales.
    return {};
  }
}

function write(data: Store): void {
  const tmp = `${FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  renameSync(tmp, FILE);
  cache = null;
}

const def = (id: string): AgentRuleDef | undefined => AGENT_RULES.find(r => r.id === id);

/** Comprueba un texto nuevo y lo devuelve limpio. Función pura (probada). */
export function checkRuleText(id: string, value: unknown): string {
  const d = def(id);
  if (!d) throw new NotFoundException('Esa regla no existe.');
  if (d.locked) throw new BadRequestException('Esta regla es una protección y no se puede cambiar desde la aplicación.');
  // eslint-disable-next-line no-control-regex
  let text = String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();
  if (id === 'tono') text = text.replace(/[.\s]+$/, '');
  if (text.length < 5) throw new BadRequestException('El texto está vacío. Si quieres volver al original, pulsa «Restaurar el original».');
  if (text.length > MAX) throw new BadRequestException(`El texto es demasiado largo (máximo ${MAX} caracteres).`);
  const missing = (d.required ?? []).filter(w => !text.includes(w));
  if (missing.length) throw new BadRequestException(`El texto tiene que conservar ${missing.map(w => `«${w}»`).join(' y ')}: el programa lo necesita para que esta regla funcione.`);
  return text;
}

/** Texto en vigor de una regla: el cambiado por el administrador o, si no hay, el original. */
export function agentRule(id: string): string {
  const original = RULE_TEXTS[id] ?? '';
  if (def(id)?.locked) return original;
  const saved = read()[id]?.text;
  return typeof saved === 'string' && saved.trim() ? saved : original;
}

export function listAgentRules() {
  const store = read();
  return AGENT_RULES.map(d => {
    const saved = d.locked ? undefined : store[d.id];
    const original = RULE_TEXTS[d.id] ?? '';
    return {
      ...d, required: d.required ?? [], locked: !!d.locked,
      text: saved?.text?.trim() ? saved.text : original,
      original,
      changed: !!saved?.text?.trim() && saved.text !== original,
      changed_at: saved?.at ?? null,
      changed_by: saved?.by ?? null,
    };
  });
}

export function saveAgentRule(id: string, value: unknown, by: string) {
  const text = checkRuleText(id, value);
  const store = { ...read() };
  if (text === RULE_TEXTS[id]) delete store[id];
  else store[id] = { text, at: new Date().toISOString(), by, previous: store[id]?.text ?? RULE_TEXTS[id] };
  write(store);
}

export function resetAgentRule(id: string) {
  if (!def(id)) throw new NotFoundException('Esa regla no existe.');
  const store = { ...read() };
  delete store[id];
  write(store);
}
