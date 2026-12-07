"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.formatForWhatsapp = formatForWhatsapp;
function formatForWhatsapp(text) {
    let out = String(text ?? '');
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label, url) => label.trim() === url || /^https?:\/\//i.test(label.trim()) ? url : `${label.trim()}: ${url}`);
    out = out.replace(/<(https?:\/\/[^\s>]+)>/g, '$1');
    out = out.replace(/(https?:\/\/[^\s]*[^\s.,;:!?)\]}"'»])[.,;:!?)\]}"'»]+(?=\s|$)/g, '$1');
    out = out.replace(/\*\*([^*\n]+)\*\*/g, '*$1*').replace(/^#{1,6}\s+(.+)$/gm, '*$1*');
    return out.trim();
}
//# sourceMappingURL=whatsapp-format.util.js.map