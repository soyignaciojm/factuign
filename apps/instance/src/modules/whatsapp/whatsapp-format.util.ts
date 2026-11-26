/**
 * Adapta el texto que escribe el modelo al formato de WhatsApp, que no entiende Markdown:
 *  - `[texto](https://…)` se envía tal cual y el enlace queda pegado al paréntesis de cierre → no se puede pulsar.
 *  - un punto o una coma justo detrás de una URL pasan a formar parte del enlace y lo rompen.
 */
export function formatForWhatsapp(text: string): string {
  let out = String(text ?? '');

  // [texto](url) → «texto: url» (o solo la url si el texto es la propia url)
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, url: string) =>
    label.trim() === url || /^https?:\/\//i.test(label.trim()) ? url : `${label.trim()}: ${url}`);

  // <https://…> → https://…
  out = out.replace(/<(https?:\/\/[^\s>]+)>/g, '$1');

  // Puntuación pegada al final de una URL: se quita para que el enlace termine limpio.
  out = out.replace(/(https?:\/\/[^\s]*[^\s.,;:!?)\]}"'»])[.,;:!?)\]}"'»]+(?=\s|$)/g, '$1');

  // Negrita y títulos de Markdown → formato de WhatsApp
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '*$1*').replace(/^#{1,6}\s+(.+)$/gm, '*$1*');

  return out.trim();
}
