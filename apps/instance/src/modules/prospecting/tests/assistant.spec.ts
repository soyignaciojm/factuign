import { webSignals, segmentOf, signalDetail, isPublicIp, safeWebUrl, NO_WEB } from '../web-signals.util';
import { approves, briefMissing, cleanBrief, checkDraft, reachable, toSequence, whyNot, type Analysis, type Brief } from '../assistant.util';
import { cleanSequence, cleanAudience, fillVars, businessName } from '../sequence.util';
import { tidyReply } from '../assistant.service';

const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const brief: Brief = { product_id: 'wayp', product_name: 'Wayp', search_id: ID(9), search_name: 'Benalmádena', link: 'https://ejemplo.es/wa/correo', link_text: 'Escribir por WhatsApp', intro: 'Soy Ana', truths: 'Hay clientes', avoid: 'nada' };
const lead = (n: number, segment: any, extra: any = {}) => ({ id: ID(n), name: `Negocio ${n}`, city: 'X', segment, detail: '', has_email: true, stage: 'nuevo', in_campaign: false, ...extra });
const analysis: Analysis = { search_id: ID(9), search_name: 'Benalmádena', at: '', leads: [lead(1, 'whatsapp_boton'), lead(2, 'whatsapp_boton', { has_email: false }), lead(3, 'solo_telefono'), lead(4, 'plataforma_reservas', { in_campaign: true }), lead(5, 'revisar')] };
const council = { schwartz: 'Conoce el síntoma pero no busca una solución todavía.', handley: 'Una carta a una sola persona, con palabras sencillas.', godin: 'Dar una prueba antes de pedir nada y no insistir.', halbert: 'Una sola petición clara y concreta en cada correo.', pautas: ['Abrir con una pregunta', 'Un detalle real', 'Salida amable'] };
const body = 'Hola,\n\n¿Quién contesta el WhatsApp de {{negocio}}?\n\n{{enlace}}';
const draft = (over: any = {}) => ({ consejo: council, campanas: [{ segmentos: ['whatsapp_boton'], nombre: 'Wayp · B', asunto: 'Una duda', cuerpo: body }], comunes: [{ espera_dias: 3, asunto: 'Una idea', cuerpo: 'Te dejo una idea útil para el día a día.\n\n{{enlace}}' }], ...over });

describe('lo que se ve en la web de un negocio', () => {
  it('pedir cita que abre WhatsApp → grupo A', () => {
    const s = webSignals('<a href="https://wa.me/34600111222"><span>Pedir cita</span></a>');
    expect(s.wa_booking).toBe(true); expect(segmentOf(s)).toBe('whatsapp_citas');
  });
  it('botón de WhatsApp sin más → B; con urgencias 24 h → variante', () => {
    expect(segmentOf(webSignals('<div class="ht-ctc"></div><a href="https://api.whatsapp.com/send?phone=34">Escríbenos</a>'))).toBe('whatsapp_boton');
    expect(segmentOf(webSignals('<a href="https://wa.me/34">Hola</a><p>Urgencias 24 horas</p>'))).toBe('whatsapp_boton_24h');
  });
  it('plataforma de reservas → C, aunque tenga botón de WhatsApp', () => {
    const s = webSignals('<a href="https://www.doctoralia.es/x">Reserva</a><a href="https://wa.me/34">WhatsApp</a>');
    expect(segmentOf(s)).toBe('plataforma_reservas'); expect(signalDetail(s)).toContain('doctoralia');
  });
  it('sin WhatsApp ni reservas → solo teléfono; sin web → revisar', () => {
    expect(segmentOf(webSignals('<p>Llámanos al 952 000 000</p>'))).toBe('solo_telefono');
    expect(segmentOf(NO_WEB)).toBe('revisar');
  });
  it('un chat automático solo cuenta si se carga como programa, no por una palabra suelta', () => {
    expect(webSignals('<p>Usamos intercom y crisp para hablar</p>').chatbots).toEqual([]);
    const s = webSignals('<script src="https://embed.tawk.to/abc/default"></script>');
    expect(s.chatbots).toEqual(['tawk.to']); expect(segmentOf(s)).toBe('chat_automatico');
  });
  it('la palabra WhatsApp dentro de un programa de la página no cuenta como texto', () => {
    expect(webSignals('<script>var a = "whatsapp";</script><p>Hola</p>').wa_text).toBe(false);
  });
});

describe('solo se leen webs públicas', () => {
  it('rechaza direcciones internas', () => {
    for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:10.0.0.1', '0.0.0.0', '100.64.0.1']) expect(isPublicIp(ip)).toBe(false);
    expect(isPublicIp('93.184.216.34')).toBe(true); expect(isPublicIp('2606:2800:220:1::1')).toBe(true);
  });
  it('solo http y https, sin puertos raros, sin IP escrita a mano ni localhost', () => {
    expect(safeWebUrl('clinica.es')?.toString()).toBe('https://clinica.es/');
    for (const v of ['', 'ftp://a.es', 'file:///etc/passwd', 'http://127.0.0.1/', 'http://localhost/', 'https://a.es:8080/', 'https://u:p@a.es/', 'http://[::1]/', 'https://servidor.internal/']) expect(safeWebUrl(v)).toBeNull();
    expect(safeWebUrl('/otra', 'https://clinica.es/a')?.toString()).toBe('https://clinica.es/otra');
    expect(safeWebUrl('http://10.0.0.1/', 'https://clinica.es/')).toBeNull();
  });
});

describe('el «sí» que guarda', () => {
  it('vale un sí corto y claro', () => { for (const t of ['sí', 'Sí, guárdalas', 'vale', 'ok', 'Adelante', 'perfecto, guárdalas', 'De acuerdo']) expect(approves(t)).toBe(true); });
  it('no vale un sí con peros, una pregunta larga ni otra cosa', () => {
    for (const t of ['', 'sí, pero cambia el asunto', 'no', 'sí pero antes quita el segundo', '¿cómo quedaría?', 'me gusta', 'vale, espera', 'sí'.padEnd(120, ' y más cosas')]) expect(approves(t)).toBe(false);
  });
});

describe('borrador de campañas', () => {
  it('sin las preguntas hechas no hay borrador', () => {
    expect(briefMissing({})).toHaveLength(6);
    expect(briefMissing(brief)).toEqual([]);
    expect(checkDraft(draft(), { ...brief, truths: '' }, analysis)).toHaveProperty('error');
  });
  it('sin análisis no hay borrador', () => { expect((checkDraft(draft(), brief, undefined) as any).error).toMatch(/analizar/); });
  it('sin el consejo completo no hay borrador', () => {
    expect((checkDraft(draft({ consejo: { ...council, godin: '' } }), brief, analysis) as any).error).toMatch(/godin/);
    expect((checkDraft(draft({ consejo: { ...council, pautas: ['una'] } }), brief, analysis) as any).error).toMatch(/pautas/);
  });
  it('un borrador correcto pasa y queda limpio', () => {
    const r: any = checkDraft(draft(), brief, analysis);
    expect(r.draft.campaigns[0].segments).toEqual(['whatsapp_boton']); expect(r.draft.common[0].wait_days).toBe(3);
  });
  it('no prepara campaña para quien hay que revisar a mano ni para un grupo sin nadie a quien escribir', () => {
    expect((checkDraft(draft({ campanas: [{ segmentos: ['revisar'], nombre: 'X', asunto: 'Una duda', cuerpo: body }] }), brief, analysis) as any).error).toMatch(/revis/);
    expect((checkDraft(draft({ campanas: [{ segmentos: ['plataforma_reservas'], nombre: 'C', asunto: 'Una duda', cuerpo: body }] }), brief, analysis) as any).error).toMatch(/no hay ningún negocio/);
  });
  it('un grupo no puede ir en dos campañas, y una variable inventada se rechaza', () => {
    const c = { segmentos: ['whatsapp_boton'], nombre: 'Wayp · B', asunto: 'Una duda', cuerpo: body };
    expect((checkDraft(draft({ campanas: [c, { ...c, nombre: 'Otra' }] }), brief, analysis) as any).error).toMatch(/dos campañas/);
    expect((checkDraft(draft({ campanas: [{ ...c, cuerpo: `${body} {{detalle}}` }] }), brief, analysis) as any).error).toMatch(/detalle/);
  });
  it('a quién se podría escribir: con correo, abierto y sin otra campaña', () => {
    expect(reachable(analysis, ['whatsapp_boton']).map(l => l.id)).toEqual([ID(1)]);
    expect(reachable(analysis, ['plataforma_reservas'])).toEqual([]);
  });
  it('el reparto deja fuera a quien está en no molestar o ya respondió, y dice por qué', () => {
    const a: Analysis = { ...analysis, leads: [lead(1, 'whatsapp_boton', { blocked: 'está en no molestar' }), lead(2, 'whatsapp_boton'), lead(3, 'whatsapp_boton', { in_campaign: true }), lead(4, 'whatsapp_boton', { has_email: false })] };
    expect(reachable(a, ['whatsapp_boton']).map(l => l.id)).toEqual([ID(2)]);
    expect(a.leads.map(whyNot)).toEqual(['está en no molestar', '', 'ya está en otra campaña', 'sin correo']);
    expect(approves('Sí, visto bueno')).toBe(true);
  });
  it('la campaña que se guarda lleva el primer correo y los comunes, con el producto', () => {
    const r: any = checkDraft(draft(), brief, analysis);
    const s = toSequence(r.draft.campaigns[0], r.draft.common, brief, 'Qué es');
    expect(s.steps).toHaveLength(2); expect(s.steps[1].wait_days).toBe(3); expect(s.product).toBe('Wayp'); expect(s.product_info).toBe('Qué es'); expect(s.paused).toBe(false);
  });
  it('cleanBrief no borra lo sabido con valores vacíos y descarta un enlace que no es https', () => {
    expect(cleanBrief(brief, { intro: '', link: 'http://malo.es' })).toMatchObject({ intro: 'Soy Ana' });
    expect(cleanBrief(brief, { link: 'http://malo.es' }).link).toBeUndefined();
  });
});

describe('negocios previstos de una campaña', () => {
  it('se guardan limpios y se conservan al guardar sin enviarlos', () => {
    const steps = [{ channel: 'email', subject: 'Una duda', body: 'Hola, te escribo por una duda que tengo.' }];
    const first = cleanSequence({ steps, audience: { segment: 'a', label: 'A', search_id: ID(9), lead_ids: [ID(1), ID(1), 'x'] } }, null);
    expect(first.audience?.lead_ids).toEqual([ID(1)]);
    expect(cleanSequence({ steps }, first).audience?.lead_ids).toEqual([ID(1)]);
    expect(cleanSequence({ steps }, null).audience).toBeUndefined();
    expect(cleanAudience({ lead_ids: ['no'] })).toBeUndefined();
  });
});

describe('nombre del negocio en un correo', () => {
  it('quita las comillas sueltas de la ficha', () => {
    expect(businessName('Centro de Osteopatía " Pablo del Pino"')).toBe('Centro de Osteopatía Pablo del Pino');
    expect(fillVars('Hola {{negocio}}', { name: 'Dra Eleuteri , Lucila' })).toBe('Hola Dra Eleuteri, Lucila');
  });
});

describe('respuesta del asistente', () => {
  it('quita negritas y el texto repetido dos veces', () => {
    expect(tidyReply('Perfecto, lo apunto y sigo.\n\n¿Qué es verdad?\nPerfecto, lo apunto y sigo.\n\n¿Qué es verdad?')).toBe('Perfecto, lo apunto y sigo.\n\n¿Qué es verdad?');
    expect(tidyReply('Abre **Campañas de correo**')).toBe('Abre Campañas de correo');
  });
});
