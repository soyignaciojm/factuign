import { normalizeBusiness, type BusinessProfile, type CallCase } from '../../common/business-profile';
import { checkProducts, type AgentProduct } from './agent-products';

/**
 * Agente de puesta en marcha: lo que tiene que saber del negocio, la propuesta que enseña y las comprobaciones
 * antes de guardar. Todo funciones puras (probadas); la conversación está en agent-setup.service.ts.
 */
export const SETUP_TOPICS: { key: string; title: string; ask: string; required: boolean }[] = [
  { key: 'actividad', title: 'A qué se dedica y dónde trabaja', ask: 'a qué se dedica el negocio, a quién atiende y en qué zona', required: true },
  { key: 'firma', title: 'Quién atiende y firma', ask: 'en nombre de quién habla el agente y firma los correos (nombre y a qué se dedica), o si firma la empresa', required: true },
  { key: 'oferta', title: 'Qué ofrece y para quién', ask: 'qué servicios o productos ofrece, qué resuelve cada uno y para quién es', required: true },
  { key: 'precios', title: 'Qué puede decir de precios', ask: 'qué precios o condiciones puede dar el agente y cuáles no', required: true },
  { key: 'objetivo', title: 'A dónde lleva a cada persona', ask: 'qué quiere que consiga el agente con quien escribe (cita, llamada, presupuesto, compra, inscripción…)', required: true },
  { key: 'citas', title: 'Cuándo se da cita', ask: 'en qué casos se da cita y qué hay que saber de la persona antes de dársela (o que no se dan citas)', required: true },
  { key: 'llamada', title: 'Llamada por teléfono', ask: 'si se ofrece que una persona del negocio llame por teléfono, y para qué', required: true },
  { key: 'limites', title: 'Qué no debe decir ni prometer', ask: 'qué no debe explicar, prometer o contestar el agente', required: true },
  { key: 'horario', title: 'Horario y contacto', ask: 'el horario de atención, la dirección y otras formas de contacto', required: false },
  { key: 'dudas', title: 'Preguntas que más le hacen', ask: 'las preguntas que más le hacen sus clientes y qué contesta', required: false },
];
const TOPIC_KEYS = SETUP_TOPICS.map(t => t.key);
export const OBJECTIVE_KEYS = ['qualify', 'sell', 'book', 'follow_up'];
export const MAX_FAQS = 20;

export type SetupFacts = Record<string, string>;
export interface SetupWeb { url: string; text: string }
export interface SetupProposal {
  signer_name: string; signer_role: string; business_type: string; objectives: string[];
  no_teach: string; products: AgentProduct[]; call_cases: CallCase[];
  phone_call: { enabled: boolean; topics: string };
  business_text: string; faqs: { q: string; a: string }[]; notes: string[];
  shown?: boolean;
}

// eslint-disable-next-line no-control-regex
const text = (v: unknown, max: number) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
const line = (v: unknown, max: number) => text(v, max * 2).replace(/\s+/g, ' ').slice(0, max);

/** Suma lo que se acaba de contar a lo que ya se sabía. Un tema que no existe se ignora. */
export function cleanFacts(prev: SetupFacts | undefined, patch: unknown): SetupFacts {
  const out: SetupFacts = {};
  const p = patch && typeof patch === 'object' ? patch as Record<string, unknown> : {};
  for (const k of TOPIC_KEYS) { const v = text(p[k], 1500) || text(prev?.[k], 1500); if (v) out[k] = v; }
  return out;
}
export function missingTopics(facts: SetupFacts | undefined): typeof SETUP_TOPICS { return SETUP_TOPICS.filter(t => t.required && !facts?.[t.key]?.trim()); }

const norm = (v: string) => v.toLowerCase().replace(/[.\s](?=\d{3}(\D|$))/g, '').replace(/,(\d{1,2})\b/g, '.$1').replace(/\.0+\b/g, '');
/**
 * Datos que aparecen en la propuesta y que nadie ha dado: importes, correos, direcciones web y teléfonos que no están
 * ni en lo que ha contado el administrador, ni en su web, ni en lo que ya había guardado.
 */
export function inventedData(proposal: string, sources: string): string[] {
  const src = norm(sources), digits = sources.replace(/\D+/g, ' ').replace(/ /g, ''), out: string[] = [];
  for (const m of proposal.matchAll(/(\d[\d.,\s]*)\s*(?:€|euros?\b|usd\b|\$)/gi)) {
    const n = norm(m[1].trim().replace(/[.,]$/, ''));
    if (n && !new RegExp(`(^|[^\\d.])${n.replace(/\./g, '\\.')}(?![\\d]|\\.\\d)`).test(src)) out.push(m[0].trim());
  }
  for (const m of proposal.matchAll(/[\w.+-]+@[\w-]+\.[\w.-]+\w/g)) if (!sources.toLowerCase().includes(m[0].toLowerCase())) out.push(m[0]);
  for (const m of proposal.matchAll(/\b(?:https?:\/\/|www\.)[^\s<>()«»"']+/gi)) {
    const u = m[0].replace(/[.,;:!?]+$/, '').replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '').toLowerCase();
    if (!sources.toLowerCase().includes(u)) out.push(m[0]);
  }
  for (const m of proposal.matchAll(/(?:\+?\d[\s.-]?){9,13}/g)) { const d = m[0].replace(/\D/g, ''); if (!digits.includes(d.slice(-9))) out.push(m[0].trim()); }
  return [...new Set(out)];
}

/** Comprueba la propuesta entera y la devuelve limpia, o dice en llano qué le falta. */
export function checkProposal(raw: any, sources: string): { proposal: SetupProposal } | { error: string } {
  const r = raw && typeof raw === 'object' ? raw : {};
  let products: AgentProduct[];
  try { products = checkProducts(r.products ?? []); } catch (e: any) { return { error: String(e?.message ?? 'La lista de productos no es válida.') }; }
  if (!products.length) return { error: 'Falta al menos un producto o servicio.' };
  const biz = normalizeBusiness({ signer_name: r.signer_name, signer_role: r.signer_role, no_teach: r.no_teach, call_cases: Array.isArray(r.call_cases) ? r.call_cases : [], phone_call: r.phone_call });
  const objectives = [...new Set((Array.isArray(r.objectives) ? r.objectives : []).map(String))].filter(o => OBJECTIVE_KEYS.includes(o as string)) as string[];
  if (!objectives.length) return { error: 'Falta al menos un objetivo.' };
  if (objectives.includes('book') && !biz.call_cases.some(c => c.active)) return { error: 'Si el agente da citas tiene que haber al menos un caso con derecho a cita. Si no las da, quita el objetivo «book».' };
  if (new Set(biz.call_cases.map(c => c.key)).size !== biz.call_cases.length) return { error: 'Hay dos casos de cita con el mismo nombre.' };
  const business_text = text(r.business_text, 7000);
  if (business_text.length < 120) return { error: 'El texto del negocio es demasiado corto: tiene que decir a qué se dedica, a quién atiende, qué ofrece y sus condiciones.' };
  const faqs = (Array.isArray(r.faqs) ? r.faqs : []).map((f: any) => ({ q: line(f?.q, 200), a: text(f?.a, 800) })).filter((f: any) => f.q && f.a).slice(0, MAX_FAQS);
  const notes = (Array.isArray(r.notes) ? r.notes : []).map((n: unknown) => line(n, 400)).filter((n: string) => n.length >= 5).slice(0, 12);
  const proposal: SetupProposal = {
    signer_name: biz.signer_name, signer_role: biz.signer_role, business_type: line(r.business_type, 80), objectives,
    no_teach: biz.no_teach, products, call_cases: biz.call_cases, phone_call: biz.phone_call, business_text, faqs, notes,
  };
  const written = JSON.stringify({ ...proposal, products: products.map(({ id: _id, ...p }) => p) });
  if (/\[[^\]\n"{}]{3,60}\]/.test([business_text, ...faqs.map((f: any) => f.a)].join('\n'))) return { error: 'Quedan huecos entre corchetes. Pregunta ese dato o quita la frase.' };
  const invented = inventedData(written.replace(/\\n/g, ' '), sources);
  if (invented.length) return { error: `Hay datos que nadie te ha dado: ${invented.slice(0, 6).join(', ')}. Quítalos o pregúntalos.` };
  return { proposal };
}

/** El documento de la base de conocimiento con las preguntas frecuentes. */
export const FAQ_TITLE = 'Preguntas frecuentes (puesta en marcha)';
export function faqDocument(faqs: { q: string; a: string }[]): string { return faqs.map(f => `${f.q}\n${f.a}`).join('\n\n'); }

/** Parte del perfil que se guarda: las indicaciones nuevas se suman a las que ya había. */
export function profilePatch(p: SetupProposal, current: Pick<BusinessProfile, 'agent_notes'>): Partial<Record<keyof BusinessProfile, any>> {
  const known = new Set(current.agent_notes.map(n => n.text.toLowerCase()));
  return {
    signer_name: p.signer_name, signer_role: p.signer_role, no_teach: p.no_teach, products: p.products, call_cases: p.call_cases, phone_call: p.phone_call,
    agent_notes: [...current.agent_notes, ...p.notes.filter(n => !known.has(n.toLowerCase())).map(n => ({ text: n, active: true }))],
  };
}

/** Texto visible de una página web, para que el agente de puesta en marcha sepa de qué va el negocio. */
export function pageText(html: string, max = 9000): string {
  const meta = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']{10,400})/i.exec(html)?.[1] ?? '';
  const title = /<title[^>]*>([^<]{2,200})/i.exec(html)?.[1] ?? '';
  const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', euro: '€', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', iquest: '¿', iexcl: '¡' };
  const body = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ');
  return [title, meta, body].join('\n')
    .replace(/&#(\d{2,6});/g, (_m, n) => { const c = Number(n); return c > 31 && c < 0x10ffff ? String.fromCodePoint(c) : ' '; })
    .replace(/&([a-z]+);/gi, (m, k) => ENT[String(k).toLowerCase()] ?? m)
    .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter((l, i, a) => l.length > 1 && l !== a[i - 1]).join('\n').slice(0, max);
}

/** Motivo por el que la IA no contesta, dicho en llano. */
export function aiProblem(reason: unknown): string {
  const r = String(reason ?? '');
  if (/credit|quota|billing/i.test(r)) return 'La cuenta de la inteligencia artificial no tiene crédito. Añádelo desde Configuración → Integraciones y vuelve a enviar el mensaje: lo que has contado no se pierde.';
  if (/api[ -]key|401|unauthor|invalid_api/i.test(r)) return 'La clave de la inteligencia artificial no es válida. Revísala en Configuración → Integraciones y vuelve a enviar el mensaje.';
  return 'La inteligencia artificial no responde ahora mismo. Vuelve a enviar el mensaje en un minuto.';
}
