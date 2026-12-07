"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BLOCKED_REPLY = exports.blockedInput = void 0;
exports.looksLikeCode = looksLikeCode;
exports.looksLikeInjection = looksLikeInjection;
const CODE_PATTERNS = [
    /```/,
    /<\s*\/?\s*(script|html|body|div|iframe|style|svg|img|form|input|link|meta)\b/i, /<\?php|<%|%>/i,
    /\b(select\s+[\s\S]{1,80}\s+from\s+\w|insert\s+into\s+\w|drop\s+(table|database)|union\s+(all\s+)?select|delete\s+from\s+\w|update\s+\w+\s+set\s+\w)/i,
    /\b(function\s*\w*\s*\(|console\.(log|error)|document\.(cookie|write|getElement)|window\.(location|open)|import\s+[\w{},*\s]+\s+from\s+['"]|require\s*\(\s*['"]|module\.exports|def\s+\w+\s*\(|print\s*\(\s*['"f]|#include\s*<|public\s+static\s+void|System\.out\.|std::|fn\s+main\s*\()/,
    /=>\s*\{|\)\s*\{\s*$|;\s*\}\s*$/m,
    /(^|\s)(curl|wget|sudo|chmod|chown|ssh|scp)\s+\S|rm\s+-rf|npm\s+(i|install|run)\b|pip3?\s+install|docker\s+(run|exec)|git\s+(clone|push|pull)\b/i,
    /\$\{[^}]+\}|\$\([^)]+\)|\{\{[^}]+\}\}|\{%[^%]+%\}/,
    /\b(eval|exec|atob|btoa|base64_decode)\s*\(/i,
    /^\s*(import\s+\w+(\s*,\s*\w+)*\s*$|from\s+[\w.]+\s+import\s+\w|using\s+[\w.]+;|package\s+[\w.]+;?\s*$)/m, /\b\w+\.\w+\(\s*['"][^'"]*['"]\s*\)/,
    /\\x[0-9a-f]{2}|\\u[0-9a-f]{4}|&#x?[0-9a-f]+;/i,
];
const INJECTION_PATTERNS = [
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
function looksLikeCode(text) {
    const t = String(text ?? '');
    if (t.includes('```'))
        return true;
    if (t.length < 6)
        return false;
    if (CODE_PATTERNS.some(re => re.test(t)))
        return true;
    const symbols = (t.match(/[{}[\];=<>|\\]/g) ?? []).length;
    return symbols >= 8 && symbols / t.length > 0.06;
}
function looksLikeInjection(text) {
    return INJECTION_PATTERNS.some(re => re.test(String(text ?? '')));
}
const blockedInput = (text) => looksLikeCode(text) || looksLikeInjection(text);
exports.blockedInput = blockedInput;
exports.BLOCKED_REPLY = 'Por aquí no se admite código de programación ni este tipo de mensajes, así que no puedo seguir atendiéndote por este canal. Si se trata de un error, un responsable revisará la conversación.';
//# sourceMappingURL=whatsapp-guard.util.js.map