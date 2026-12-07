"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FOLLOWUP_TEMPLATES = void 0;
exports.templateComponents = templateComponents;
exports.FOLLOWUP_TEMPLATES = [
    {
        name: 'recordatorio_suave',
        label: 'Recordatorio suave',
        language: 'es_ES',
        category: 'MARKETING',
        bodyText: 'Hola {{1}}, ¿pudiste revisar la información que te enviamos? Seguimos a tu disposición para cualquier duda. 😊',
    },
    {
        name: 'reactivacion',
        label: 'Reactivación',
        language: 'es_ES',
        category: 'MARKETING',
        bodyText: 'Hola {{1}}, seguimos por aquí. ¿Te gustaría que retomemos tu consulta? Estaremos encantados de ayudarte.',
    },
    {
        name: 'ultima_oportunidad',
        label: 'Última oportunidad',
        language: 'es_ES',
        category: 'MARKETING',
        bodyText: 'Hola {{1}}, vamos a cerrar tu consulta por ahora. Si sigues interesado, responde a este mensaje y lo retomamos enseguida.',
    },
];
function templateComponents(def) {
    return [
        { type: 'BODY', text: def.bodyText, example: { body_text: [['Cliente']] } },
    ];
}
//# sourceMappingURL=followup-templates.util.js.map