/**
 * Prospección: reglas sin IA y sin red. Todo lo que decide si un negocio encaja, si ya lo tenemos o si
 * no se le debe molestar está aquí, con pruebas.
 */

export type WhatsappStatus = 'confirmado' | 'probable' | 'no_detectado';
export interface Evidence { signal: string; text: string; source: 'google_maps' | 'web' | 'resenas'; url?: string }

export interface Requirements {
  /** Trabaja con cita previa (por su categoría o porque Google lo indica). */
  cita_previa?: boolean;
  /** `confirmado`: enlace o widget visto; `probable`: además vale un móvil publicado. */
  whatsapp?: '' | 'confirmado' | 'probable';
  web?: boolean;
  /** `true` = solo encaja si NO tiene web. */
  sin_web?: boolean;
  telefono?: boolean;
  email?: boolean;
  /** Mínimo de reseñas en Google. */
  min_resenas?: number;
  excluir_cadenas?: boolean;
}

export interface Place {
  place_id: string; name: string; category: string; categories: string[];
  address: string; city: string; postal_code: string; lat: number | null; lng: number | null;
  phone_e164: string; phone_kind: '' | 'movil' | 'fijo'; website: string; domain: string;
  rating: number | null; reviews_count: number; opening_hours: { day: string; hours: string }[];
  maps_url: string; closed: boolean; info_text: string; reviews: { text: string; stars: number | null }[];
}
export interface Contacts { emails: string[]; whatsapps: string[]; socials: string[] }

const strip = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Teléfono español a +34XXXXXXXXX. Devuelve '' si no es un número español válido. */
export function phoneE164(raw: unknown): string {
  let d = String(raw ?? '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1); else if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('34')) d = d.slice(2);
  return /^[6789]\d{8}$/.test(d) ? `+34${d}` : '';
}
export function phoneKind(e164: string): '' | 'movil' | 'fijo' {
  const m = /^\+34([6789])/.exec(e164);
  return !m ? '' : (m[1] === '6' || m[1] === '7') ? 'movil' : 'fijo';
}

/** Páginas que no son la web propia del negocio: no sirven como «tiene web» ni para deduplicar. */
const NOT_OWN_SITE = /(^|\.)(facebook|instagram|wa|whatsapp|linktr|booksy|treatwell|fresha|doctoralia|google|goo|g|bit|tiktok|twitter|x|youtube|linkedin|wixsite|business|negocio|paginasamarillas|tripadvisor|yelp|miora|planity|timp|bewe|koibox)\.[a-z.]+$/;
/** Dominio sin «www.»; '' si no hay dirección válida. */
export function domainOf(url: unknown): string {
  const s = String(url ?? '').trim();
  if (!s) return '';
  try {
    const h = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`).hostname.toLowerCase().replace(/^www\./, '');
    return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h) ? h : '';
  } catch { return ''; }
}
export function isOwnSite(domain: string): boolean { return !!domain && !NOT_OWN_SITE.test(domain); }

const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
const JUNK_EMAIL = /(\.(png|jpe?g|gif|webp|svg)$)|(^(noreply|no-reply|donotreply|example|ejemplo|tu|your|usuario|user|nombre|email|correo)@)|(@(example|ejemplo|domain|dominio|sentry|wixpress|sentry-next)\.)|(@.*\.(wixpress|sentry)\.)/;
/** Correos válidos y útiles, sin repetir; primero los del dominio del negocio. */
export function cleanEmails(list: unknown, domain = ''): string[] {
  const out: string[] = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const e = String(raw ?? '').trim().toLowerCase().replace(/^mailto:/, '').split('?')[0];
    if (EMAIL.test(e) && !JUNK_EMAIL.test(e) && e.length <= 120 && !out.includes(e)) out.push(e);
  }
  return out.sort((a, b) => Number(b.endsWith(`@${domain}`)) - Number(a.endsWith(`@${domain}`)));
}

/** Convierte un resultado del buscador de Google Maps de Apify en un negocio nuestro. `null` si no sirve. */
export function placeFromApify(it: any): Place | null {
  const place_id = String(it?.placeId ?? '').trim(), name = String(it?.title ?? '').trim();
  if (!place_id || !name) return null;
  const phone = phoneE164(it?.phoneUnformatted || it?.phone);
  const website = String(it?.website ?? '').trim().slice(0, 500);
  const info: string[] = [];
  // «additionalInfo» es un objeto de grupos → lista de {etiqueta: true/false}; solo interesan las que son ciertas.
  for (const group of Object.values(it?.additionalInfo ?? {})) for (const o of Array.isArray(group) ? group : []) {
    for (const [k, v] of Object.entries(o ?? {})) if (v === true) info.push(k);
  }
  const num = (v: any) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    place_id, name: name.slice(0, 200),
    category: String(it?.categoryName ?? '').slice(0, 120),
    categories: (Array.isArray(it?.categories) ? it.categories : []).map((c: any) => String(c).slice(0, 80)).slice(0, 10),
    address: String(it?.address ?? '').slice(0, 300), city: String(it?.city ?? '').slice(0, 120),
    postal_code: String(it?.postalCode ?? '').replace(/\D/g, '').slice(0, 5),
    lat: num(it?.location?.lat), lng: num(it?.location?.lng),
    phone_e164: phone, phone_kind: phoneKind(phone), website, domain: domainOf(website),
    rating: num(it?.totalScore), reviews_count: Math.max(0, Math.round(Number(it?.reviewsCount) || 0)),
    opening_hours: (Array.isArray(it?.openingHours) ? it.openingHours : []).slice(0, 7)
      .map((h: any) => ({ day: String(h?.day ?? '').slice(0, 20), hours: String(h?.hours ?? '').slice(0, 80) })),
    maps_url: String(it?.url ?? '').slice(0, 500),
    closed: it?.permanentlyClosed === true || it?.temporarilyClosed === true,
    info_text: info.join(' · ').slice(0, 600),
    reviews: (Array.isArray(it?.reviews) ? it.reviews : []).filter((r: any) => String(r?.text ?? '').trim())
      .slice(0, 12).map((r: any) => ({ text: String(r.text).replace(/\s+/g, ' ').trim().slice(0, 400), stars: num(r?.stars) })),
  };
}

/** Lo que devuelve el extractor de contactos de la web, limpio. */
export function contactsFromApify(it: any, domain = ''): Contacts {
  const arr = (v: any) => (Array.isArray(v) ? v.map((x: any) => String(x ?? '').trim()).filter(Boolean) : []);
  return {
    emails: cleanEmails(it?.emails, domain).slice(0, 5),
    whatsapps: [...new Set(arr(it?.whatsapps))].slice(0, 3),
    socials: [...new Set([...arr(it?.instagrams), ...arr(it?.facebooks)])].slice(0, 4),
  };
}

const WA_LINK = /(^|\/\/)(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|wa\.link)\//i;
/**
 * WhatsApp, solo por señales públicas: nunca se pregunta a WhatsApp si un número existe.
 * confirmado = enlace o widget visto (en su web o como web en Google Maps); probable = publica un móvil.
 */
export function detectWhatsapp(p: Pick<Place, 'website' | 'phone_kind' | 'maps_url'>, c: Contacts | null): { status: WhatsappStatus; evidence: Evidence[] } {
  const evidence: Evidence[] = [];
  if (WA_LINK.test(p.website)) evidence.push({ signal: 'whatsapp', text: 'En Google Maps su «web» es un enlace de WhatsApp', source: 'google_maps', url: p.maps_url });
  const link = c?.whatsapps?.[0];
  if (link) evidence.push({ signal: 'whatsapp', text: 'Enlace de WhatsApp en su web', source: 'web', url: /^https?:\/\//.test(link) ? link : undefined });
  if (evidence.length) return { status: 'confirmado', evidence };
  if (p.phone_kind === 'movil') return { status: 'probable', evidence: [{ signal: 'whatsapp', text: 'Publica un móvil como teléfono del negocio', source: 'google_maps', url: p.maps_url }] };
  return { status: 'no_detectado', evidence: [] };
}

const APPOINTMENT_TRADES = /peluquer|barber|estetic|belleza|unas|manicur|pedicur|depila|pestan|cejas|maquill|masaj|spa\b|fisio|osteopat|quiroprac|podolog|dental|dentista|odontolog|ortodon|veterin|psicolog|nutricion|dietist|logoped|optica|optometr|tatua|piercing|micropigment|medicina estetica|clinica|taller|mecanic|itv|neumatic|chapa|entrenador personal|pilates|yoga|acupunt|laser/;
const APPOINTMENT_INFO = /cita|reserva|appointment/;
/** Trabaja con cita previa: por el tipo de negocio o porque Google lo indica en la ficha. */
export function worksByAppointment(p: Pick<Place, 'category' | 'categories' | 'info_text' | 'maps_url'>): Evidence | null {
  const cats = [p.category, ...p.categories].filter(Boolean);
  const hit = cats.find(c => APPOINTMENT_TRADES.test(strip(c)));
  if (hit) return { signal: 'cita_previa', text: `Tipo de negocio que trabaja con cita: ${hit}`, source: 'google_maps', url: p.maps_url };
  const info = p.info_text.split(' · ').find(t => APPOINTMENT_INFO.test(strip(t)));
  return info ? { signal: 'cita_previa', text: `Google indica: ${info}`, source: 'google_maps', url: p.maps_url } : null;
}

const REVIEW_SIGNALS: { signal: string; label: string; re: RegExp }[] = [
  { signal: 'no_cogen_telefono', label: 'Reseña: cuesta que cojan el teléfono', re: /no (cogen|coge|contestan|contesta|responden|atienden) (el |al )?(telefono|movil|whatsapp)|nunca (cogen|contestan|responden)|imposible (contactar|hablar|llamar)|no hay (forma|manera) de (contactar|hablar|que cojan)/ },
  { signal: 'cuesta_cita', label: 'Reseña: cuesta conseguir cita', re: /(imposible|dificil|cuesta|complicado) (conseguir|coger|pedir|pillar) (una )?cita|no (hay|dan|tienen) citas?|semanas? para (una )?cita|lista de espera/ },
  { signal: 'cita_fallida', label: 'Reseña: problema con una cita', re: /(tenia|teniamos|con) cita.{0,60}(no (me|nos) (atend|avis)|cerrad|esper|cancel)|(cancel|cambi)aron (la|mi) cita|no (me|nos) avisaron|se olvidaron de (mi|la) cita/ },
];
/** Quejas en las reseñas que el producto resuelve, con la frase literal como prueba. */
export function reviewSignals(p: Pick<Place, 'reviews' | 'maps_url'>): Evidence[] {
  const out: Evidence[] = [];
  for (const def of REVIEW_SIGNALS) {
    const r = p.reviews.find(x => def.re.test(strip(x.text)));
    if (r) out.push({ signal: def.signal, text: `${def.label}: «${r.text.slice(0, 180)}»`, source: 'resenas', url: p.maps_url });
  }
  return out;
}

const GENERIC = /\b(peluqueria|barberia|barber ?shop|centro|estetica|clinica|dental|fisioterapia|salon|de|del|la|el|los|las|y|sl|s\.l\.|unisex|belleza|veterinaria|taller|studio|estudio)\b/g;
/** Nombre reducido a lo que distingue a la marca, para detectar cadenas. */
export function brandKey(name: string, cities: string[] = []): string {
  const first = strip(name).split(/\s[-|·(]\s?|\s+-\s+/)[0];
  let key = ` ${first.replace(/[^a-z0-9 ]/g, ' ').replace(GENERIC, ' ').replace(/\s+/g, ' ').trim()} `;
  // «Vitaldent Benalmádena» y «Vitaldent» son la misma marca: la localidad no cuenta.
  for (const c of cities) { const k = strip(c).replace(/[^a-z0-9 ]/g, ' ').trim(); if (k.length >= 3) key = key.split(` ${k} `).join(' '); }
  return key.replace(/\s+/g, ' ').trim();
}
/**
 * Posibles cadenas o franquicias dentro de una misma búsqueda: la misma marca o el mismo dominio propio
 * en 3 o más locales. Devuelve los place_id afectados.
 */
export function findChains(places: (Pick<Place, 'place_id' | 'name' | 'domain'> & { city?: string })[], min = 3): Set<string> {
  const cities = [...new Set(places.map(p => p.city ?? '').filter(Boolean))];
  const groups = new Map<string, string[]>();
  const add = (k: string, id: string) => { if (k) groups.set(k, [...(groups.get(k) ?? []), id]); };
  for (const p of places) {
    const b = brandKey(p.name, cities);
    if (b.length >= 4) add(`n:${b}`, p.place_id);
    if (isOwnSite(p.domain)) add(`d:${p.domain}`, p.place_id);
  }
  const out = new Set<string>();
  for (const ids of groups.values()) if (new Set(ids).size >= min) ids.forEach(id => out.add(id));
  return out;
}

export interface LeadFacts {
  place: Place; emails: string[]; whatsapp: WhatsappStatus; appointment: boolean; chain: boolean;
}
/** Requisitos obligatorios, con reglas. Devuelve el primer motivo por el que no encaja, o '' si encaja. */
export function failedRequirement(f: LeadFacts, r: Requirements): string {
  const p = f.place, hasWeb = isOwnSite(p.domain);
  if (p.closed) return 'Google lo marca como cerrado';
  if (r.excluir_cadenas && f.chain) return 'Parece una cadena o franquicia (varios locales con la misma marca)';
  if (r.cita_previa && !f.appointment) return 'No consta que trabaje con cita previa';
  if (r.whatsapp === 'confirmado' && f.whatsapp !== 'confirmado') return 'No se ha visto WhatsApp en su web ni en Google Maps';
  if (r.whatsapp === 'probable' && f.whatsapp === 'no_detectado') return 'No se ha detectado WhatsApp ni publica un móvil';
  if (r.web && !hasWeb) return 'No tiene web propia';
  if (r.sin_web && hasWeb) return 'Ya tiene web propia';
  if (r.telefono && !p.phone_e164) return 'No publica teléfono';
  if (r.email && !f.emails.length) return 'No se ha encontrado un correo';
  if (r.min_resenas && p.reviews_count < r.min_resenas) return `Tiene menos de ${r.min_resenas} reseñas`;
  return '';
}

/** Puntuación base de 0 a 100, igual para todos: la IA solo puede moverla un poco y explicar el motivo. */
export function baseScore(f: LeadFacts, signals: Evidence[]): number {
  const p = f.place;
  let s = 40;
  if (f.appointment) s += 10;
  s += f.whatsapp === 'confirmado' ? 10 : f.whatsapp === 'probable' ? 5 : 0;
  s += p.reviews_count >= 200 ? 12 : p.reviews_count >= 50 ? 8 : p.reviews_count >= 15 ? 4 : 0;
  s += Math.min(18, signals.filter(e => e.source === 'resenas').length * 9);
  if (f.emails.length) s += 4;
  if (p.phone_e164) s += 4;
  if (f.chain) s -= 15;
  if (p.rating != null && p.rating < 3.5 && p.reviews_count >= 15) s -= 5;
  return Math.max(0, Math.min(100, Math.round(s)));
}

export interface Suppressed { place_id?: string | null; email?: string | null; domain?: string | null; phone?: string | null; reason?: string }
/** ¿Está en la lista de «no molestar» (no interesado, baja, ya es cliente)? Devuelve el motivo o ''. */
export function suppressedReason(p: Pick<Place, 'place_id' | 'domain' | 'phone_e164'>, emails: string[], list: Suppressed[]): string {
  for (const s of list) {
    if ((s.place_id && s.place_id === p.place_id)
      || (s.phone && s.phone === p.phone_e164)
      || (s.domain && isOwnSite(s.domain) && s.domain === p.domain)
      || (s.email && emails.includes(String(s.email).toLowerCase()))) return s.reason || 'manual';
  }
  return '';
}

/**
 * Quita de una búsqueda los negocios repetidos (misma ficha o mismo teléfono) y los que ya están guardados
 * (misma ficha, teléfono o web propia). Devuelve los que quedan y cuántos se han quitado por cada causa.
 */
export function dedupe<T extends Pick<Place, 'place_id' | 'phone_e164' | 'domain'>>(
  found: T[], known: { place_id?: string | null; phone_e164?: string | null; domain?: string | null }[],
): { fresh: T[]; repeated: number; already: number } {
  const ids = new Set<string>(), phones = new Set<string>(), domains = new Set<string>();
  for (const k of known) {
    if (k.place_id) ids.add(k.place_id);
    if (k.phone_e164) phones.add(k.phone_e164);
    if (k.domain && isOwnSite(k.domain)) domains.add(k.domain);
  }
  const fresh: T[] = [];
  let repeated = 0, already = 0;
  const seenIds = new Set<string>(), seenPhones = new Set<string>();
  for (const p of found) {
    if (ids.has(p.place_id) || (p.phone_e164 && phones.has(p.phone_e164)) || (isOwnSite(p.domain) && domains.has(p.domain))) { already++; continue; }
    // Dentro de la misma búsqueda no se deduplica por web: dos locales de una marca son dos visitas distintas.
    if (seenIds.has(p.place_id) || (p.phone_e164 && seenPhones.has(p.phone_e164))) { repeated++; continue; }
    seenIds.add(p.place_id); if (p.phone_e164) seenPhones.add(p.phone_e164);
    fresh.push(p);
  }
  return { fresh, repeated, already };
}

/** Agrupa por código postal (o ciudad) y ordena cada zona de norte a sur, para salir a la calle con una ruta. */
export function routeGroups<T extends { postal_code?: string | null; city?: string | null; lat?: number | null; lng?: number | null }>(leads: T[]): { zone: string; leads: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const l of leads) {
    const zone = [l.postal_code, l.city].filter(Boolean).join(' ') || 'Sin zona';
    groups.set(zone, [...(groups.get(zone) ?? []), l]);
  }
  return [...groups.entries()]
    .map(([zone, list]) => ({ zone, leads: list.sort((a, b) => (b.lat ?? 0) - (a.lat ?? 0) || (a.lng ?? 0) - (b.lng ?? 0)) }))
    .sort((a, b) => b.leads.length - a.leads.length || a.zone.localeCompare(b.zone));
}

/** Horario de ese día tal como lo da Google (en español o en inglés). Sin horario devuelve null. */
export function hoursFor(opening: { day: string; hours: string }[], date: Date): string | null {
  if (!opening?.length) return null;
  const names = [['domingo', 'sunday'], ['lunes', 'monday'], ['martes', 'tuesday'], ['miercoles', 'wednesday'], ['jueves', 'thursday'], ['viernes', 'friday'], ['sabado', 'saturday']][date.getDay()];
  const row = opening.find(o => names.includes(strip(o.day)));
  return row ? row.hours : null;
}

/** Plantillas de campaña por producto: lo que se propone al elegir qué se vende. */
export const CAMPAIGN_TEMPLATES: { key: string; label: string; product: string; sectors: string[]; requirements: Requirements; signals: string }[] = [
  {
    key: 'agenda', label: 'Agenda inteligente (cita previa)',
    product: 'Agenda inteligente: reserva las citas sola, las confirma con el cliente, las cambia de día si no puede ir y avisa el día antes y unas horas antes',
    sectors: ['peluquería', 'barbería', 'centro de estética', 'fisioterapia', 'clínica dental'],
    requirements: { cita_previa: true, telefono: true, excluir_cadenas: true },
    signals: 'Reseñas que digan que no cogen el teléfono o que cuesta conseguir cita; muchas reseñas (mucho volumen de clientes); negocio independiente',
  },
  {
    key: 'whatsapp', label: 'Agente de WhatsApp',
    product: 'Agente de inteligencia artificial que atiende el WhatsApp del negocio',
    sectors: ['clínica dental', 'fisioterapia', 'centro de estética'],
    requirements: { whatsapp: 'probable', excluir_cadenas: true },
    signals: 'Reseñas que digan que no contestan; horario amplio; trabajan con cita',
  },
  {
    key: 'chat_web', label: 'Chat para la web',
    product: 'Chat con inteligencia artificial para la web del negocio',
    sectors: ['clínica dental', 'inmobiliaria', 'academia'],
    requirements: { web: true, excluir_cadenas: true },
    signals: 'Muchas reseñas; servicios que generan preguntas antes de comprar',
  },
  {
    key: 'web', label: 'Página web',
    product: 'Página web del negocio',
    sectors: ['peluquería', 'taller mecánico', 'restaurante'],
    requirements: { sin_web: true, telefono: true, min_resenas: 15, excluir_cadenas: true },
    signals: 'Buenas reseñas y muchas, pero sin web propia',
  },
];
