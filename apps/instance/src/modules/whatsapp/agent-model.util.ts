/**
 * Modelo con el que contesta el agente de WhatsApp y del chat de la web.
 * Va fijo en el programa: quien usa la aplicación no tiene que elegir nada.
 * WHATSAPP_AGENT_MODEL (variable del servidor) solo existe para hacer pruebas.
 */
export const AGENT_MODEL = 'gpt-5.4';
/** Si el modelo principal no responde, se prueba con estos, en orden. */
export const AGENT_FALLBACKS = ['gpt-4.1', 'gpt-4o-mini'];

export function agentModels(): string[] {
  const first = (process.env.WHATSAPP_AGENT_MODEL || '').trim() || AGENT_MODEL;
  return [first, ...AGENT_FALLBACKS.filter(m => m !== first)];
}

/**
 * Parámetros de la llamada según la familia del modelo. Los gpt-5 no admiten `max_tokens` ni `temperature`
 * y hay que decirles cuánto «pensar» antes de contestar (`reasoning_effort`); lo que piensan cuenta dentro
 * del tope de respuesta, por eso se les deja más margen.
 */
export function agentModelParams(model: string, maxTokens: number): Record<string, unknown> {
  if (!/^(gpt-5|o\d)/.test(model)) return { max_tokens: maxTokens, temperature: 0.7 };
  const effort = (process.env.WHATSAPP_AGENT_EFFORT || '').trim() || (/^gpt-5(-|$)/.test(model) ? 'minimal' : 'none');
  const thinks = effort !== 'none' && effort !== 'minimal';
  return { max_completion_tokens: thinks ? maxTokens + 1500 : maxTokens, reasoning_effort: effort };
}
