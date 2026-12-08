/**
 * Utilidades para montar HTML con datos que escribe otra persona (clientes, contactos del chat, cabeceras).
 * Todo lo que no sea HTML propio pasa por aquí antes de entrar en un PDF o en un correo.
 */

/** Texto → texto seguro dentro de HTML (contenido y atributos entre comillas). */
export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Color en hexadecimal (#rgb o #rrggbb); cualquier otra cosa se cambia por el de reserva. */
export function safeColor(value: unknown, fallback: string): string {
  const v = String(value ?? '').trim();
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(v) ? v : fallback;
}

/** Dirección de una imagen: solo http(s) o una imagen incrustada. Devuelve '' si no lo es. */
export function safeImageUrl(value: unknown): string {
  const v = String(value ?? '').trim();
  return /^https?:\/\/[^\s"'<>]+$/i.test(v) || /^data:image\/(?:png|jpe?g|gif|webp|svg\+xml);base64,[a-z0-9+/=]+$/i.test(v) ? v : '';
}

/** Dirección IP (v4 o v6) tal cual, o '' si el texto no lo es. */
export function safeIp(value: unknown): string {
  const v = String(value ?? '').trim();
  return /^[0-9a-f.:]{3,45}$/i.test(v) ? v : '';
}
