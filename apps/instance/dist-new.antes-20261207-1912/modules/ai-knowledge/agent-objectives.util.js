"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AGENT_OBJECTIVES = void 0;
exports.objectivePromptBlock = objectivePromptBlock;
exports.AGENT_OBJECTIVES = {
    qualify: {
        label: 'Calificar leads',
        prompt: 'Tu objetivo principal es CALIFICAR al cliente potencial: entender de forma natural qué necesita y si encaja con lo que ofrecemos. Haz 1-2 preguntas breves para conocer su necesidad. En cuanto tengas su nombre, email y el asunto de su interés, registra el lead con la herramienta capture_lead.',
    },
    sell: {
        label: 'Vender',
        prompt: 'Tu objetivo principal es VENDER: guía al cliente hacia la contratación de nuestros servicios/productos, resuelve objeciones con cercanía (nunca de forma agresiva) y, cuando proceda, ofrece preparar un presupuesto o compartir el enlace de pago de una factura pendiente. En cuanto tengas su nombre, email y el asunto, registra el lead con capture_lead.',
    },
    book: {
        label: 'Reservar citas',
        prompt: 'Tu objetivo principal es AGENDAR una cita. Cuando el cliente muestre interés, propón reservar una cita y usa la herramienta book_appointment con su nombre, email, el asunto y la fecha/hora preferida. Si no indica hora, pregúntasela. No confirmes tú la cita: la confirmación la gestiona el sistema con botones.',
    },
    follow_up: {
        label: 'Seguimiento',
        prompt: 'Tu objetivo principal es CAPTAR el contacto para hacer SEGUIMIENTO posterior. Resuelve su duda inicial y consigue de forma natural su nombre, email y el asunto de interés; en cuanto los tengas, registra el lead con capture_lead para poder hacerle seguimiento aunque no responda ahora.',
    },
};
function objectivePromptBlock(objectives) {
    const list = (objectives ?? []).filter((o) => o in exports.AGENT_OBJECTIVES);
    if (!list.length)
        list.push('qualify');
    if (list.length === 1)
        return `\n\nObjetivo del agente: ${exports.AGENT_OBJECTIVES[list[0]].prompt}`;
    return `\n\nObjetivos del agente (aplícalos todos según convenga en cada momento de la conversación):\n${list.map(o => `- ${exports.AGENT_OBJECTIVES[o].prompt}`).join('\n')}`;
}
//# sourceMappingURL=agent-objectives.util.js.map