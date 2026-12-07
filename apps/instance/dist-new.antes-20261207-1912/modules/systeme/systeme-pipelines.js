"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_PIPELINE = exports.LEAD_PIPELINES = void 0;
exports.resolvePipeline = resolvePipeline;
exports.LEAD_PIPELINES = [
    { key: 'presencial1112', label: 'presencial1112', tag: 'PRESENCIAL112',
        when: 'Interesado en la formación GRATUITA del 1 de diciembre (sesión gratis presencial).' },
    { key: 'claude', label: 'claude', tag: 'CLAUPRESENCIAL',
        when: 'Interesado en la formación de Claude del 10 de diciembre (Claude para directivos, de pago).' },
    { key: 'consultoria', label: 'consultoria', tag: 'consultoria',
        when: 'Interesado en servicios: consultoría, automatización, agentes de IA, desarrollo a medida o cualquier otra cosa.' },
];
exports.DEFAULT_PIPELINE = 'consultoria';
function resolvePipeline(key) {
    return exports.LEAD_PIPELINES.find(p => p.key === key) ?? exports.LEAD_PIPELINES.find(p => p.key === exports.DEFAULT_PIPELINE);
}
//# sourceMappingURL=systeme-pipelines.js.map