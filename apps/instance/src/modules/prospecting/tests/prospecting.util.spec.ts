import {
  phoneE164, phoneKind, domainOf, isOwnSite, cleanEmails, placeFromApify, contactsFromApify, detectWhatsapp,
  worksByAppointment, reviewSignals, brandKey, findChains, failedRequirement, baseScore, suppressedReason,
  dedupe, routeGroups, hoursFor, type Place, type LeadFacts,
} from '../prospecting.util';

const place = (over: Partial<Place> = {}): Place => ({
  place_id: 'p1', name: 'Peluquería Marta', category: 'Peluquería', categories: ['Peluquería'],
  address: 'Calle Sol 1', city: 'Benalmádena', postal_code: '29631', lat: 36.6, lng: -4.5,
  phone_e164: '+34612345678', phone_kind: 'movil', website: 'https://peluqueriamarta.es', domain: 'peluqueriamarta.es',
  rating: 4.7, reviews_count: 120, opening_hours: [], maps_url: 'https://maps.google.com/?cid=1', closed: false,
  info_text: '', reviews: [], ...over,
});
const facts = (over: Partial<LeadFacts> = {}): LeadFacts => ({ place: place(), emails: [], whatsapp: 'probable', appointment: true, chain: false, ...over });

describe('teléfonos', () => {
  it('normaliza los formatos españoles habituales', () => {
    expect(phoneE164('612 34 56 78')).toBe('+34612345678');
    expect(phoneE164('+34 952-44-55-66')).toBe('+34952445566');
    expect(phoneE164('0034612345678')).toBe('+34612345678');
    expect(phoneE164('34612345678')).toBe('+34612345678');
  });
  it('rechaza lo que no es un número español', () => {
    expect(phoneE164('+44 20 7946 0958')).toBe('');
    expect(phoneE164('12345')).toBe('');
    expect(phoneE164('512345678')).toBe('');
    expect(phoneE164(null)).toBe('');
  });
  it('distingue móvil de fijo', () => {
    expect(phoneKind('+34612345678')).toBe('movil');
    expect(phoneKind('+34712345678')).toBe('movil');
    expect(phoneKind('+34952445566')).toBe('fijo');
    expect(phoneKind('')).toBe('');
  });
});

describe('web y correos', () => {
  it('saca el dominio y sabe si es web propia', () => {
    expect(domainOf('https://www.Peluqueriamarta.es/contacto?x=1')).toBe('peluqueriamarta.es');
    expect(domainOf('peluqueriamarta.es')).toBe('peluqueriamarta.es');
    expect(domainOf('')).toBe('');
    expect(isOwnSite('peluqueriamarta.es')).toBe(true);
    expect(isOwnSite('facebook.com')).toBe(false);
    expect(isOwnSite('m.facebook.com')).toBe(false);
    expect(isOwnSite('wa.me')).toBe(false);
    expect(isOwnSite('booksy.com')).toBe(false);
    expect(isOwnSite('')).toBe(false);
  });
  it('limpia correos: quita basura y repetidos, primero los del dominio', () => {
    expect(cleanEmails(['Info@Gmail.com', 'hola@peluqueriamarta.es', 'logo@2x.png', 'noreply@x.es', 'info@gmail.com', 'x@sentry.io', 'mailto:cita@peluqueriamarta.es?subject=a'], 'peluqueriamarta.es'))
      .toEqual(['hola@peluqueriamarta.es', 'cita@peluqueriamarta.es', 'info@gmail.com']);
    expect(cleanEmails(null)).toEqual([]);
  });
});

describe('datos de Apify', () => {
  it('convierte un resultado de Google Maps', () => {
    const p = placeFromApify({
      placeId: 'abc', title: 'Barbería Paco', categoryName: 'Barbería', categories: ['Barbería', 'Peluquería'],
      address: 'Av. Mar 3, 29630 Benalmádena', city: 'Benalmádena', postalCode: '29630', location: { lat: 36.59, lng: -4.52 },
      phone: '952 44 55 66', phoneUnformatted: '+34952445566', website: 'https://wa.me/34612345678', totalScore: 4.8, reviewsCount: 87,
      openingHours: [{ day: 'lunes', hours: '10:00 a 20:00' }], url: 'https://maps.google.com/?cid=9',
      additionalInfo: { Planificación: [{ 'Se recomienda pedir cita': true }, { 'Admite visitas sin cita': false }] },
      reviews: [{ text: '  Muy bien \n todo ', stars: 5 }, { text: '', stars: 4 }],
    })!;
    expect(p.place_id).toBe('abc');
    expect(p.phone_e164).toBe('+34952445566');
    expect(p.phone_kind).toBe('fijo');
    expect(p.domain).toBe('wa.me');
    expect(p.info_text).toBe('Se recomienda pedir cita');
    expect(p.reviews).toEqual([{ text: 'Muy bien todo', stars: 5 }]);
    expect(p.closed).toBe(false);
  });
  it('descarta lo que no tiene ficha o nombre y marca los cerrados', () => {
    expect(placeFromApify({ title: 'Sin id' })).toBeNull();
    expect(placeFromApify({ placeId: 'x' })).toBeNull();
    expect(placeFromApify({ placeId: 'x', title: 'Y', permanentlyClosed: true })!.closed).toBe(true);
  });
  it('limpia los contactos de la web', () => {
    const c = contactsFromApify({ emails: ['a@b.es', 'a@b.es'], whatsapps: ['https://wa.me/34600000000', 'https://wa.me/34600000000'], instagrams: ['https://instagram.com/x'] }, 'b.es');
    expect(c).toEqual({ emails: ['a@b.es'], whatsapps: ['https://wa.me/34600000000'], socials: ['https://instagram.com/x'] });
  });
});

describe('WhatsApp por señales públicas', () => {
  const none = { emails: [], whatsapps: [], socials: [] };
  it('confirmado si hay enlace en la web o en Google Maps', () => {
    expect(detectWhatsapp(place({ website: 'https://wa.me/34612345678' }), none).status).toBe('confirmado');
    const r = detectWhatsapp(place({ phone_kind: 'fijo' }), { ...none, whatsapps: ['https://api.whatsapp.com/send?phone=34600000000'] });
    expect(r.status).toBe('confirmado');
    expect(r.evidence[0].source).toBe('web');
  });
  it('probable con móvil publicado; no detectado con fijo o sin teléfono', () => {
    expect(detectWhatsapp(place(), none).status).toBe('probable');
    expect(detectWhatsapp(place({ phone_kind: 'fijo' }), none).status).toBe('no_detectado');
    expect(detectWhatsapp(place({ phone_kind: '' }), null).status).toBe('no_detectado');
  });
});

describe('cita previa y reseñas', () => {
  it('reconoce los negocios de cita por categoría o por lo que dice Google', () => {
    expect(worksByAppointment(place())?.signal).toBe('cita_previa');
    expect(worksByAppointment(place({ category: 'Clínica de fisioterapia', categories: [] }))).not.toBeNull();
    expect(worksByAppointment(place({ category: 'Ferretería', categories: ['Ferretería'] }))).toBeNull();
    expect(worksByAppointment(place({ category: 'Asesoría', categories: [], info_text: 'Acceso en silla de ruedas · Se requiere cita' }))?.text).toContain('Se requiere cita');
  });
  it('encuentra las quejas que el producto resuelve y cita la frase', () => {
    const p = place({ reviews: [
      { text: 'Muy majos y buen corte', stars: 5 },
      { text: 'Imposible, nunca cogen el teléfono para pedir hora', stars: 2 },
      { text: 'Es muy difícil conseguir cita, siempre lleno', stars: 3 },
    ] });
    const s = reviewSignals(p);
    expect(s.map(e => e.signal)).toEqual(['no_cogen_telefono', 'cuesta_cita']);
    expect(s[0].text).toContain('nunca cogen el teléfono');
    expect(reviewSignals(place({ reviews: [{ text: 'Todo perfecto, me cogieron el teléfono enseguida', stars: 5 }] }))).toEqual([]);
  });
});

describe('cadenas', () => {
  it('reduce el nombre a la marca', () => {
    expect(brandKey('Peluquería Llongueras - Benalmádena')).toBe('llongueras');
    expect(brandKey('Clínica Dental Vitaldent (Arroyo)')).toBe('vitaldent');
  });
  it('marca la misma marca o el mismo dominio en 3 locales o más', () => {
    const list = [
      { place_id: 'a', name: 'Vitaldent Benalmádena', domain: 'vitaldent.com', city: 'Benalmádena' },
      { place_id: 'b', name: 'Clínica Dental Vitaldent - Torremolinos', domain: 'vitaldent.com' },
      { place_id: 'c', name: 'Vitaldent', domain: '' },
      { place_id: 'h', name: 'María Peluqueros', domain: '' }, { place_id: 'i', name: 'María Estilistas', domain: '' }, { place_id: 'j', name: 'María José Unisex', domain: '' },
      { place_id: 'd', name: 'Dental Ruiz', domain: 'dentalruiz.es' },
      { place_id: 'e', name: 'Peluquería Ana', domain: 'facebook.com' },
      { place_id: 'f', name: 'Barbería Luis', domain: 'facebook.com' },
      { place_id: 'g', name: 'Estética Mar', domain: 'facebook.com' },
    ];
    expect([...findChains(list)].sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('requisitos obligatorios', () => {
  it('encaja cuando lo cumple todo', () => {
    expect(failedRequirement(facts(), { cita_previa: true, telefono: true, excluir_cadenas: true })).toBe('');
  });
  it('dice el primer motivo por el que no encaja', () => {
    expect(failedRequirement(facts({ place: place({ closed: true }) }), {})).toMatch(/cerrado/);
    expect(failedRequirement(facts({ chain: true }), { excluir_cadenas: true })).toMatch(/cadena/);
    expect(failedRequirement(facts({ chain: true }), {})).toBe('');
    expect(failedRequirement(facts({ appointment: false }), { cita_previa: true })).toMatch(/cita previa/);
    expect(failedRequirement(facts({ whatsapp: 'probable' }), { whatsapp: 'confirmado' })).toMatch(/WhatsApp/);
    expect(failedRequirement(facts({ whatsapp: 'probable' }), { whatsapp: 'probable' })).toBe('');
    expect(failedRequirement(facts({ whatsapp: 'no_detectado' }), { whatsapp: 'probable' })).toMatch(/WhatsApp/);
    expect(failedRequirement(facts({ place: place({ domain: 'facebook.com' }) }), { web: true })).toMatch(/web propia/);
    expect(failedRequirement(facts(), { sin_web: true })).toMatch(/Ya tiene web/);
    expect(failedRequirement(facts({ place: place({ phone_e164: '' }) }), { telefono: true })).toMatch(/teléfono/);
    expect(failedRequirement(facts(), { email: true })).toMatch(/correo/);
    expect(failedRequirement(facts(), { min_resenas: 200 })).toMatch(/200 reseñas/);
  });
});

describe('puntuación base', () => {
  it('sube con las señales y baja con cadena o mala nota; siempre entre 0 y 100', () => {
    const plain = baseScore(facts({ place: place({ reviews_count: 3 }), whatsapp: 'no_detectado' }), []);
    const strong = baseScore(facts({ emails: ['a@b.es'], whatsapp: 'confirmado', place: place({ reviews_count: 300 }) }), [
      { signal: 'no_cogen_telefono', text: '', source: 'resenas' }, { signal: 'cuesta_cita', text: '', source: 'resenas' },
    ]);
    expect(strong).toBeGreaterThan(plain);
    expect(strong).toBeLessThanOrEqual(100);
    expect(baseScore(facts({ chain: true }), [])).toBeLessThan(baseScore(facts(), []));
    expect(baseScore(facts({ place: place({ rating: 2.9 }) }), [])).toBeLessThan(baseScore(facts(), []));
  });
});

describe('lista de no molestar y duplicados', () => {
  it('reconoce a quien no hay que molestar por ficha, teléfono, web propia o correo', () => {
    const p = place();
    expect(suppressedReason(p, [], [{ place_id: 'p1', reason: 'no_interesado' }])).toBe('no_interesado');
    expect(suppressedReason(p, [], [{ phone: '+34612345678', reason: 'baja' }])).toBe('baja');
    expect(suppressedReason(p, [], [{ domain: 'peluqueriamarta.es', reason: 'cliente' }])).toBe('cliente');
    expect(suppressedReason(p, ['hola@x.es'], [{ email: 'Hola@x.es' }])).toBe('manual');
    expect(suppressedReason(p, [], [{ place_id: 'otro' }, { phone: '+34600000000' }])).toBe('');
  });
  it('una página compartida (Facebook) no bloquea a otros negocios', () => {
    expect(suppressedReason(place({ domain: 'facebook.com' }), [], [{ domain: 'facebook.com', reason: 'baja' }])).toBe('');
  });
  it('quita repetidos de la búsqueda y los ya guardados', () => {
    const found = [
      place({ place_id: 'a', phone_e164: '+34600000001', domain: 'a.es' }),
      place({ place_id: 'a', phone_e164: '+34600000001', domain: 'a.es' }),
      place({ place_id: 'b', phone_e164: '+34600000001', domain: 'b.es' }),
      place({ place_id: 'c', phone_e164: '+34600000003', domain: 'guardada.es' }),
      place({ place_id: 'd', phone_e164: '+34600000004', domain: 'facebook.com' }),
      place({ place_id: 'e', phone_e164: '', domain: 'facebook.com' }),
      place({ place_id: 'f', phone_e164: '+34600000009', domain: 'f.es' }),
    ];
    const r = dedupe(found, [{ domain: 'guardada.es' }, { phone_e164: '+34600000009' }, { domain: 'facebook.com' }]);
    expect(r.fresh.map(p => p.place_id)).toEqual(['a', 'd', 'e']);
    expect(r.repeated).toBe(2);
    expect(r.already).toBe(2);
  });
});

describe('ruta y horario', () => {
  it('agrupa por zona, las zonas con más negocios primero y cada una de norte a sur', () => {
    const g = routeGroups([
      { postal_code: '29630', city: 'Benalmádena', lat: 36.59, lng: -4.5 },
      { postal_code: '29631', city: 'Benalmádena', lat: 36.60, lng: -4.5 },
      { postal_code: '29630', city: 'Benalmádena', lat: 36.61, lng: -4.5 },
      { postal_code: '', city: '', lat: null, lng: null },
    ]);
    expect(g.map(x => x.zone)).toEqual(['29630 Benalmádena', '29631 Benalmádena', 'Sin zona']);
    expect(g[0].leads.map(l => l.lat)).toEqual([36.61, 36.59]);
  });
  it('da el horario del día pedido', () => {
    const open = [{ day: 'lunes', hours: '10:00 a 20:00' }, { day: 'Sábado', hours: 'Cerrado' }];
    expect(hoursFor(open, new Date(2026, 11, 21))).toBe('10:00 a 20:00'); // lunes
    expect(hoursFor(open, new Date(2026, 11, 19))).toBe('Cerrado');       // sábado
    expect(hoursFor(open, new Date(2026, 11, 22))).toBeNull();
    expect(hoursFor([], new Date())).toBeNull();
  });
});
