/**
 * Objetivo principal del agente IA de WhatsApp, elegido en el wizard de instalación por negocio.
 * Cada objetivo aporta un bloque de instrucciones que se inyecta en el system prompt de aiReply()
 * y determina qué herramientas (function calling) se exponen al modelo.
 */
export type AgentObjective = 'sell' | 'qualify' | 'book' | 'follow_up';

export const AGENT_OBJECTIVES: Record<AgentObjective, { label: string; prompt: string }> = {
  qualify: {
    label: 'Calificar leads',
    prompt:
      'Tu objetivo principal es CALIFICAR al cliente potencial: entender de forma natural qué necesita y si encaja con lo que ofrecemos. Haz 1-2 preguntas breves para conocer su necesidad. En cuanto tengas su nombre, email y el asunto de su interés, registra el lead con la herramienta capture_lead.',
  },
  sell: {
    label: 'Vender',
    prompt:
      'Tu objetivo principal es VENDER: guía al cliente hacia la contratación de nuestros servicios/productos, resuelve objeciones con cercanía (nunca de forma agresiva) y, cuando proceda, ofrece preparar un presupuesto o compartir el enlace de pago de una factura pendiente. En cuanto tengas su nombre, email y el asunto, registra el lead con capture_lead.',
  },
  book: {
    label: 'Reservar citas',
    prompt:
      'Tu objetivo principal es AGENDAR una cita. Cuando el cliente muestre interés, propón reservar una cita y usa la herramienta book_appointment con su nombre, email, el asunto y la fecha/hora preferida. Si no indica hora, pregúntasela. No confirmes tú la cita: la confirmación la gestiona el sistema con botones.',
  },
  follow_up: {
    label: 'Seguimiento',
    prompt:
      'Tu objetivo principal es CAPTAR el contacto para hacer SEGUIMIENTO posterior. Resuelve su duda inicial y consigue de forma natural su nombre, email y el asunto de interés; en cuanto los tengas, registra el lead con capture_lead para poder hacerle seguimiento aunque no responda ahora.',
  },
};

export function objectivePromptBlock(objectives?: string[] | null): string {
  const list = (objectives ?? []).filter((o): o is AgentObjective => o in AGENT_OBJECTIVES);
  if (!list.length) list.push('qualify');
  if (list.length === 1) return `\n\nObjetivo del agente: ${AGENT_OBJECTIVES[list[0]].prompt}`;
  return `\n\nObjetivos del agente (aplícalos todos según convenga en cada momento de la conversación):\n${list.map(o => `- ${AGENT_OBJECTIVES[o].prompt}`).join('\n')}`;
}
