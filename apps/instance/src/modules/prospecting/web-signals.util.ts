/**
 * Qué se ve en la web de un negocio sobre cómo atiende hoy (WhatsApp, chat automático, reservas) y en qué grupo cae.
 * Funciones puras: leen el HTML tal como llega, sin ejecutar JavaScript. Un widget que se cargue por JavaScript puede
 * no aparecer, por eso lo dudoso se marca para revisar a mano y nunca se afirma.
 */
export interface WebSignals {
  ok: boolean;
  wa_links: number;
  wa_plugins: string[];
  wa_text: boolean;
  wa_booking: boolean;
  chatbots: string[];
  booking_platforms: string[];
  booking_text: string[];
  urgent_24h: boolean;
}

const WA_HREF = /href=["'][^"']*(?:wa\.me|api\.whatsapp\.com|web\.whatsapp\.com)/gi;
const WA_PLUGINS = ['joinchat', 'ht-ctc', 'click-to-chat', 'getbutton', 'elfsight', 'qlwapp', 'nta-wa', 'whatsapp-button', 'wpfront-notification'];
/** Los chats automáticos solo se buscan en el `src` de scripts e iframes: las palabras sueltas («intercom», «crisp») dan falsos positivos. */
const CHATBOTS = ['tawk.to', 'crisp.chat', 'intercom', 'tidio', 'livechatinc', 'zdassets', 'hs-scripts', 'manychat', 'landbot', 'chatbase', 'botpress', 'voiceflow',
  'drift', 'smartsupp', 'chaty', 'leadconnector', 'msgsndr', 'wati', 'callbell', 'respond.io', 'chatwoot', 'typebot'];
const BOOKING = ['doctoralia', 'booksy', 'treatwell', 'calendly', 'simplybook', 'reservio', 'bookitit', 'koibox', 'flowww', 'gesden', 'agendapro', 'fresha', 'setmore', 'acuity'];
const BOOKING_TEXT = ['cita online', 'reserva online', 'pedir cita', 'reservar cita', 'solicitar cita', 'coge tu cita'];
const SRC = /<(?:script|iframe)[^>]+src=["']([^"']+)/gi;

export const NO_WEB: WebSignals = { ok: false, wa_links: 0, wa_plugins: [], wa_text: false, wa_booking: false, chatbots: [], booking_platforms: [], booking_text: [], urgent_24h: false };

export function webSignals(rawHtml: string): WebSignals {
  const raw = String(rawHtml ?? '');
  const html = raw.toLowerCase();
  const srcs = [...raw.matchAll(SRC)].map(m => m[1].toLowerCase());
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  return {
    ok: true,
    wa_links: (raw.match(WA_HREF) ?? []).length,
    wa_plugins: WA_PLUGINS.filter(p => html.includes(p)),
    wa_text: text.includes('whatsapp'),
    wa_booking: /href=["'][^"']*(?:wa\.me|api\.whatsapp\.com)[^>]*>(?:\s*<[^>]+>)*[^<]*(?:cita|reserv)/i.test(raw) || /(?:cita|reserv)[a-záéíóú ]{0,30} por whatsapp/.test(text),
    chatbots: CHATBOTS.filter(c => srcs.some(s => s.includes(c))),
    booking_platforms: BOOKING.filter(b => html.includes(b)),
    booking_text: BOOKING_TEXT.filter(b => text.includes(b)),
    urgent_24h: /urgencias?\s*24/.test(text),
  };
}

export type SegmentKey = 'whatsapp_citas' | 'whatsapp_boton_24h' | 'whatsapp_boton' | 'plataforma_reservas' | 'solo_telefono' | 'chat_automatico' | 'revisar';

export const SEGMENTS: Record<SegmentKey, { letter: string; label: string; pain: string }> = {
  whatsapp_citas: { letter: 'A', label: 'WhatsApp como recepción', pain: 'Las citas se piden por WhatsApp y alguien deja de atender para contestar; los mensajes se acumulan y se responden por la noche.' },
  whatsapp_boton: { letter: 'B', label: 'Botón de WhatsApp sin nadie detrás', pain: 'Tienen botón de WhatsApp pero quien escribe fuera de hora espera y se va.' },
  whatsapp_boton_24h: { letter: 'B urgencias', label: 'WhatsApp y urgencias 24 h', pain: 'Anuncian urgencias 24 h: ¿quién contesta de madrugada?' },
  plataforma_reservas: { letter: 'C', label: 'La agenda es de otro', pain: 'Reservan con una plataforma externa: los datos de los clientes se quedan allí y los huecos por cancelación se quedan vacíos.' },
  solo_telefono: { letter: 'D', label: 'Solo teléfono', pain: 'Sin WhatsApp ni reservas en la web: las llamadas se pierden mientras atienden.' },
  chat_automatico: { letter: 'E', label: 'Ya tiene un chat automático', pain: 'Su web carga un chat de terceros: hay que mirarlo a mano antes de escribirle, puede que ya lo tenga resuelto.' },
  revisar: { letter: 'Revisar', label: 'Sin web o no carga', pain: 'No se ha podido leer su web: no se puede afirmar nada de ella. Revisar a mano antes de escribirle.' },
};

/** En qué grupo cae un negocio según lo visto en su web. El orden importa: gana la señal más concreta. */
export function segmentOf(s: WebSignals): SegmentKey {
  if (!s.ok) return 'revisar';
  if (s.chatbots.length) return 'chat_automatico';
  if (s.wa_booking) return 'whatsapp_citas';
  if (s.booking_platforms.length) return 'plataforma_reservas';
  const wa = s.wa_links > 0 || s.wa_plugins.length > 0;
  if (wa && s.urgent_24h) return 'whatsapp_boton_24h';
  if (wa) return 'whatsapp_boton';
  return 'solo_telefono';
}

/** El detalle comprobado de un negocio, en una frase corta para quien redacta. */
export function signalDetail(s: WebSignals): string {
  if (!s.ok) return 'web sin leer';
  const out: string[] = [];
  if (s.wa_booking) out.push('pedir cita abre WhatsApp');
  else if (s.wa_links || s.wa_plugins.length) out.push(`botón o enlace de WhatsApp${s.wa_plugins.length ? ` (${s.wa_plugins.slice(0, 2).join(', ')})` : ''}`);
  if (s.booking_platforms.length) out.push(`reservas con ${s.booking_platforms.slice(0, 2).join(' y ')}`);
  else if (s.booking_text.length) out.push(`habla de «${s.booking_text[0]}»`);
  if (s.chatbots.length) out.push(`chat de ${s.chatbots.slice(0, 2).join(', ')}`);
  if (s.urgent_24h) out.push('urgencias 24 h');
  return out.join('; ') || 'ni WhatsApp ni reservas en la web';
}

/** ¿Es una dirección de internet de verdad? Se rechaza todo lo que apunte a la propia máquina o a una red interna. */
export function isPublicIp(ip: string): boolean {
  const v = String(ip ?? '').toLowerCase().replace(/^::ffff:/, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v)) {
    const [a, b] = v.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    return true;
  }
  if (!v.includes(':')) return false;
  if (v === '::' || v === '::1') return false;
  return !/^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v);
}

/** Dirección que se va a pedir, o null si no es una web normal (solo http/https, puerto habitual, sin usuario ni IP escrita a mano). */
export function safeWebUrl(value: unknown, base?: string): URL | null {
  let v = String(value ?? '').trim();
  if (!v) return null;
  if (!base && !/^https?:\/\//i.test(v)) v = `https://${v}`;
  let u: URL;
  try { u = base ? new URL(v, base) : new URL(v); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  if (u.port && !['80', '443'].includes(u.port)) return null;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':') || /(^|\.)(localhost|local|internal|lan)$/i.test(host)) return null;
  return u;
}
