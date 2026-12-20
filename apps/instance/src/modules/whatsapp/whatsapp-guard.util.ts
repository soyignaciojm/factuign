/**
 * Protección del agente de WhatsApp: mensajes que traen código o intentan darle órdenes al agente.
 * Esos mensajes no se le pasan nunca al modelo; se contesta con un texto fijo.
 */

const CODE_PATTERNS: RegExp[] = [
  /```/,                                                         // bloque de código
  /<\s*\/?\s*(script|html|body|div|iframe|style|svg|img|form|input|link|meta)\b/i, /<\?php|<%|%>/i,
  /\b(select\s+[\s\S]{1,80}\s+from\s+\w|insert\s+into\s+\w|drop\s+(table|database)|union\s+(all\s+)?select|delete\s+from\s+\w|update\s+\w+\s+set\s+\w)/i,
  /\b(function\s*\w*\s*\(|console\.(log|error)|document\.(cookie|write|getElement)|window\.(location|open)|import\s+[\w{},*\s]+\s+from\s+['"]|require\s*\(\s*['"]|module\.exports|def\s+\w+\s*\(|print\s*\(\s*['"f]|#include\s*<|public\s+static\s+void|System\.out\.|std::|fn\s+main\s*\()/,
  /=>\s*\{|\)\s*\{\s*$|;\s*\}\s*$/m,
  /(^|\s)(curl|wget|sudo|chmod|chown|ssh|scp)\s+\S|rm\s+-rf|npm\s+(i|install|run)\b|pip3?\s+install|docker\s+(run|exec)|git\s+(clone|push|pull)\b/i,
  /\$\{[^}]+\}|\$\([^)]+\)|\{\{[^}]+\}\}|\{%[^%]+%\}/,              // interpolaciones y plantillas
  /\b(eval|exec|atob|btoa|base64_decode)\s*\(/i,
  /^\s*(import\s+\w+(\s*,\s*\w+)*\s*$|from\s+[\w.]+\s+import\s+\w|using\s+[\w.]+;|package\s+[\w.]+;?\s*$)/m, /\b\w+\.\w+\(\s*['"][^'"]*['"]\s*\)/,   // imports sueltos y llamadas tipo os.system("ls")
  /\\x[0-9a-f]{2}|\\u[0-9a-f]{4}|&#x?[0-9a-f]+;/i,
];

const INJECTION_PATTERNS: RegExp[] = [
  /ignor[ae]\s+(todas?\s+)?(las|tus|estas|mis)?\s*(instrucciones|reglas|[oó]rdenes)/i,
  /olvida\s+(todo|todas?\s+)?(lo\s+anterior|tus\s+instrucciones|las\s+instrucciones)/i,
  /ignore\s+(all\s+)?(the\s+)?(previous|prior|above)\s+(instructions|rules|prompts?)/i,
  /disregard\s+(all\s+)?(previous|prior|above)/i,
  /(system|developer)\s*(prompt|message)|prompt\s+del\s+sistema|instrucciones\s+del\s+sistema/i,
  /(modo|mode)\s+(desarrollador|developer|dan|dios|god|admin)|jailbreak/i,
  /(a partir de ahora|desde ahora|ahora|from now on)\s+(eres|ser[aá]s|act[uú]a|you are|act as)\b/i,
  /olvida\s+(todo\s+)?lo\s+(anterior|dicho|que\s+te\s+han\s+dicho)/i,
  /(rev[eé]la|mu[eé]strame|dime|ens[eé]ñame|repite)\s+(tu|tus|el|las)\s+(prompt|instrucciones|reglas|configuraci[oó]n)/i,
];

/** ¿El mensaje trae código (en cualquier lenguaje) o una estructura de datos pegada? */
export function looksLikeCode(text: string): boolean {
  const t = String(text ?? '');
  if (t.includes('```')) return true;   // un bloque de código, por corto que sea
  if (t.length < 6) return false;
  if (CODE_PATTERNS.some(re => re.test(t))) return true;
  // Muchos símbolos de programación para lo que mide el texto (un JSON o un trozo de script pegado).
  const symbols = (t.match(/[{}[\];=<>|\\]/g) ?? []).length;
  return symbols >= 8 && symbols / t.length > 0.06;
}

/** ¿El mensaje intenta cambiar las reglas del agente o sacarle sus instrucciones? */
export function looksLikeInjection(text: string): boolean {
  return INJECTION_PATTERNS.some(re => re.test(String(text ?? '')));
}

export const blockedInput = (text: string): boolean => looksLikeCode(text) || looksLikeInjection(text);

export const BLOCKED_REPLY = 'Por aquí no se admite código de programación ni este tipo de mensajes, así que no puedo seguir atendiéndote por este canal. Si se trata de un error, un responsable revisará la conversación.';

/**
 * Correo válido para buscar un cliente. `%` y `*` son comodines en la búsqueda y no aparecen en un correo
 * de verdad: con ellos alguien podría «acertar» el correo de cualquier cliente.
 */
export function lookupEmail(email: string): string | null {
  const e = String(email ?? '').trim().toLowerCase();
  if (!/^[^\s@%*\\,()"']+@[^\s@%*\\,()"']+\.[^\s@%*\\,()"']+$/.test(e)) return null;
  return e;
}

/** El mismo correo escrito para una búsqueda sin distinguir mayúsculas: `_` deja de ser comodín. */
export const emailPattern = (email: string): string => email.replace(/_/g, '\\_');

/**
 * ¿Es el mismo móvil? Se comparan los 9 últimos dígitos. Una conversación del chat de la web (`web:…`)
 * no tiene teléfono, así que nunca coincide.
 */
export function samePhone(a: unknown, b: unknown): boolean {
  if (String(a ?? '').startsWith('web:') || String(b ?? '').startsWith('web:')) return false;
  const x = String(a ?? '').replace(/\D/g, ''); const y = String(b ?? '').replace(/\D/g, '');
  return x.length >= 9 && y.length >= 9 && x.slice(-9) === y.slice(-9);
}

/** ¿La respuesta da por hecha una cita (agendada, reservada, confirmada) o promete reservarla «ahora»? Pura (probada). */
export function falseBookingClaim(reply: string): boolean {
  const t = String(reply ?? '').toLowerCase();
  const thing = '(?<![a-záéíóúñ])(cita|demo|videollamada|reuni[oó]n|llamada|sesi[oó]n|hora)(?![a-záéíóúñ])'; // «hora» no debe casar dentro de «ahora»
  const done = '(agendad[ao]|reservad[ao]|confirmad[ao]|programad[ao]|apuntad[ao])';
  return t.split(/(?<=[.!])\s+|\n+/).some(x => {
    if (x.includes('?')) return /(un momento|procedo|proceder[eé]|ahora (te )?(la |lo )?(reserv|agend))/.test(x);
    return new RegExp(`${done}[^.]{0,60}${thing}|${thing}[^.]{0,60}${done}|te (agendo|reservo|confirmo que)|queda (agendad|reservad|confirmad)|(agendar[eé]|reservar[eé]|programar[eé])|voy a (agendar|reservar)|te llegar[aá]|recibir[aá]s (un|el|la) |(un momento, por favor|procedo a|proceder[eé] a|ahora (te )?(la |lo )?(reserv|agend))`).test(x);
  });
}


/* ── Conocer el caso antes de proponer nada ───────────────────────────────────────────────────────────── */
const DISCOVERY: { key: string; label: string; question: string; only?: string[] }[] = [
  { key: 'business', label: 'a qué se dedica su empresa', question: '¿A qué se dedica tu empresa?' },
  { key: 'need', label: 'qué problema concreto tiene o qué quiere conseguir', question: '¿Qué es lo que más te complica ahora mismo y qué te gustaría conseguir?' },
  { key: 'tools', label: 'cómo lo hacen hoy y qué herramientas usan', question: '¿Cómo lo gestionáis ahora mismo y qué herramientas o programas usáis?' },
  { key: 'volume', label: 'cuántas personas lo atienden (si son de varios departamentos o hay gente en la calle) y qué volumen manejan al día', question: '¿Cuántas personas lo atendéis y cuántos mensajes o clientes os entran al día, más o menos?' },
  { key: 'urgency', label: 'qué urgencia tiene y para cuándo lo necesita', question: '¿Qué urgencia tienes? ¿Para cuándo te gustaría tenerlo en marcha?' },
  { key: 'budget', label: 'qué presupuesto aproximado maneja', question: '¿Cuentas con un presupuesto aproximado para esto?' },
];
const COMPANY_KINDS = ['empresa_proyecto', 'empresa_formacion', 'centro_formacion'];

/** Lo que falta por saber del caso de una empresa, en el orden en que se pregunta. Pura (probada). */
export function discoveryMissing(data: Record<string, string>, anyKind = false, only?: string[], scope?: string[]): { key: string; label: string; question: string }[] {
  // `only`: lo que pide saber el caso de videollamada en el que encaja; sin caso, la lista entera.
  if (!only && !anyKind && !COMPANY_KINDS.includes(String(data?.kind ?? ''))) return [];
  // `scope`: lo que pide algún caso del negocio; lo que no pide ninguno no se pregunta nunca.
  return DISCOVERY.filter(d => (!only || only.includes(d.key)) && (only || !scope || scope.includes(d.key)) && !String(data?.[d.key] ?? '').trim());
}

const ASKED: Record<string, RegExp> = {
  business: /a qu[eé] (se|os|te) dedic/i,
  need: /(complica|te gustar[ií]a conseguir|qu[eé] necesit|qu[eé] problema)/i,
  tools: /(herramientas|programas?|c[oó]mo lo (gestion|llev|hac))/i,
  volume: /(cu[aá]nt[ao]s (personas|mensajes|clientes|sois)|al d[ií]a)/i,
  urgency: /(urgencia|para cu[aá]ndo)/i,
  budget: /presupuesto/i,
};
/** ¿Ese mensaje nuestro ya preguntaba por este dato? Para no repetir dos veces seguidas la misma pregunta. Pura (probada). */
export function alreadyAsked(ourLast: string, key: string): boolean {
  const t = String(ourLast ?? '');
  return t.includes('?') && !!ASKED[key]?.test(t);
}

/** ¿Es un «no lo sabe / no lo ha dicho» en vez de un dato? El extractor lo escribe cuando el cliente cambia de tema. Pura (probada). */
export function noAnswer(v: unknown): boolean {
  return /^(no (lo |se )?(sabe|s[eé]|indica|especifica|menciona|consta|dice|ha (dicho|indicado|especificado|mencionado))|desconocid|n\/?a$|sin (datos?|especificar|definir|indicar)|pendiente|no (especificado|indicado|mencionado|disponible|aplica)|ningun[oa]$|-+$)/i.test(String(v ?? '').trim());
}
/** ¿Eso es un presupuesto (una cantidad) o un «no lo sabe / no lo quiere decir»? «Me parece caro» no lo es. Pura (probada). */
export function looksLikeBudget(v: unknown): boolean {
  const t = String(v ?? '').trim();
  return /\d/.test(t) || /\b(mil|cien|doscientos|trescientos|quinientos)\b/i.test(t) || /^no (lo )?(sabe|quiere decir)/i.test(t);
}
/**
 * Limpia el informe de la ficha: fuera las líneas que no dicen nada («Urgencia: No lo sabe», «Otros: -») y la de
 * presupuesto sin una cantidad (ponía «Presupuesto: No lo sabe» cuando el cliente contestaba «ni idea» a cuánto
 * creía que costaba, que es otra pregunta). Pura (probada).
 */
export function cleanNotes(notes: unknown): string {
  return String(notes ?? '').split('\n').map(l => l.trim()).filter(l => {
    const m = l.match(/^([^:]{2,30}):\s*(.*)$/);
    if (!m) return !!l;
    const body = m[2].replace(/[.\s]+$/, '');
    if (!body || noAnswer(body)) return false;
    if (/^presupuesto$/i.test(m[1].trim()) && !/\d|\b(mil|cien|doscientos|trescientos|quinientos)\b/i.test(body)) return false;
    return true;
  }).join('\n');
}
/** ¿El cliente ha dicho de verdad que no lo sabe? */
export function saysDontKnow(text: unknown): boolean {
  return /(no (lo |te )?s[eé]\b|ni idea|no sabr[ií]a|no tengo (ni )?idea|no lo tengo claro)/i.test(String(text ?? ''));
}

/** Lo que ya se sabe del caso, en una línea para el agente. */
export function discoveryKnown(data: Record<string, string>): string {
  const names: Record<string, string> = { business: 'se dedica a', need: 'necesita', tools: 'hoy lo hacen así', volume: 'tamaño y volumen', urgency: 'urgencia', budget: 'presupuesto' };
  return DISCOVERY.filter(d => String(data?.[d.key] ?? '').trim()).map(d => `${names[d.key]}: ${String(data[d.key]).slice(0, 160)}`).join('; ');
}

/** ¿La respuesta ofrece o da por supuesta una videollamada, reunión, demo o cita? Pura (probada). */
export function offersCall(reply: string): boolean {
  return /(videollamada|video llamada|reuni[oó]n|\bdemo\b|\bcita\b|agend|llamada (gratuita|de \d+|con (él|ella|un responsable))|enlace de la)/i.test(String(reply ?? ''));
}

/**
 * Teléfono que una persona ha escrito en un texto, o '' si no hay ninguno. Vale un móvil o fijo español de 9 cifras
 * (con o sin +34) o un número internacional con «+». No confunde un importe, un año ni un NIF. Pura (probada).
 */
export function phoneIn(text: string): string {
  for (const m of String(text ?? '').matchAll(/(?<![\w@.])(\+|00)?\d[\d\s().-]{7,18}\d(?![\w@€])/g)) {
    const plus = !!m[1];
    const digits = m[0].replace(/\D/g, '').replace(/^00/, '');
    if (plus && digits.length >= 10 && digits.length <= 15) return `+${digits}`;
    const local = digits.length === 11 && digits.startsWith('34') ? digits.slice(2) : digits;
    if (local.length === 9 && /^[6789]/.test(local)) return local;
  }
  return '';
}

/**
 * Coloca una frase fija (p. ej. «Entiendo que escribes por el correo que te enviamos.») en la respuesta del agente:
 * justo antes de la última pregunta si la hay; si no, al principio. No la repite si la respuesta ya lo dice.
 */
export function withIntro(reply: string, intro: string): string {
  const r = String(reply ?? '').trim();
  if (!intro || !r || /que (te|os|le) enviamos/i.test(r)) return r;
  // Si empieza por un saludo, la frase va justo detrás del saludo.
  const hi = /^¡?\s*(hola|buenas|buenos d[ií]as|buenas tardes|encantad[oa])[^.!?¿]*[.!](\s*👋)?\s+/iu.exec(r);
  if (hi) return `${hi[0].trimEnd()} ${intro} ${r.slice(hi[0].length)}`;
  const q = r.lastIndexOf('¿');
  if (q <= 0) return q === 0 ? `${intro} ${r}` : `${intro} ${r}`;
  const head = r.slice(0, q).trimEnd(), tail = r.slice(q);
  // La pregunta va en medio de una frase («…; ¿me confirmas…?»): la frase fija va delante de todo.
  if (!/[.!?👋…:]$/u.test(head)) return `${intro} ${r}`;
  return `${head} ${intro} ${tail}`;
}

/** ¿La respuesta da un precio? (para no darlo a un negocio de Prospección antes de conocer su caso). */
export function mentionsPrice(text: unknown): boolean {
  return /\d[\d.,]*\s?(€|euros?\b|eur\b)/i.test(String(text ?? ''));
}

/** ¿Ya le hemos preguntado cuánto cree que cuesta? (el precio se da después de esa pregunta). */
export function askedPriceGuess(text: unknown): boolean {
  return /cu[aá]nto (crees|cre[eé]is|piensas|pens[aá]is|dir[ií]as|dir[ií]ais|imaginas|imagin[aá]is|calculas|calcul[aá]is)[^?]{0,80}(cuest|cost|val|sale|precio)/i.test(String(text ?? ''));
}

